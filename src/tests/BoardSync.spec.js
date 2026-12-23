/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
	get: vi.fn(),
	put: vi.fn(),
	showError: vi.fn(),
	notes: [],
	pending: {},
}))
vi.mock('@nextcloud/axios', () => ({ default: { get: mocks.get, put: mocks.put } }))
vi.mock('@nextcloud/dialogs', () => ({ showError: mocks.showError }))
vi.mock('@nextcloud/router', () => ({ generateUrl: (path) => path }))
vi.mock('../Logger.js', () => ({ default: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('../store.js', () => ({
	default: {
		notes: {
			get notes() { return mocks.notes },
			get favoritePending() { return mocks.pending },
			getNote: (id) => mocks.notes.find((note) => note.id === id),
			updateNote: (note) => Object.assign(mocks.notes.find((item) => item.id === note.id), note),
			setNoteAttribute: ({ noteId, attribute, value }) => {
				mocks.notes.find((note) => note.id === noteId)[attribute] = value
			},
			removeNote: (id) => { mocks.notes = mocks.notes.filter((note) => note.id !== id) },
		},
	},
}))

import { applyMetadata, createDocument, readDocument } from '../BoardMetadata.js'
import { fetchNote, loadBoardDocuments, moveBoardCategories, setBoardColor, setBoardColors, toggleBoardFavorite } from '../NotesService.js'

const now = Date.parse('2026-12-22T09:00:00.000Z')
function makeNote(id, etag, body = 'Text') {
	const note = { id, etag, title: 'Note ' + id, modified: now / 1000, category: '', favorite: false, readonly: false, content: createDocument(body, now) }
	return { ...note, reference: { ...note } }
}

beforeEach(() => {
	vi.stubGlobal('t', (_app, str) => str)
	vi.useFakeTimers()
	vi.setSystemTime(now + 1000)
	mocks.get.mockReset()
	mocks.put.mockReset()
	mocks.showError.mockReset()
	mocks.notes = [makeNote(1, 'a')]
	mocks.pending = {}
})

afterEach(() => {
	vi.useRealTimers()
	vi.unstubAllGlobals()
})

describe('board synchronization', () => {
	it('only records an actual note opening as the last viewed note', async () => {
		mocks.get.mockResolvedValue({ data: { ...mocks.notes[0] } })
		await fetchNote(1)
		await fetchNote(1, false)
		expect(mocks.get.mock.calls.map(([url]) => url)).toEqual([
			'apps/notes/notes/1',
			'apps/notes/notes/1?trackView=0',
		])
	})

	it('does not send metadata if a local content edit begins during the read', async () => {
		const remote = { ...mocks.notes[0] }
		mocks.get.mockImplementationOnce(async () => {
			mocks.notes[0].unsaved = true
			return { data: remote }
		})
		await expect(setBoardColor(1, 'sky')).rejects.toThrow()
		expect(mocks.put).not.toHaveBeenCalled()
	})

	it('rejects invalid single-note colors before making a request', async () => {
		await expect(setBoardColor(1, 'not-a-color')).rejects.toThrow()
		expect(mocks.get).not.toHaveBeenCalled()
	})

	it('colors several notes using independent ETags without changing their text, category, dates or manual order', async () => {
		mocks.notes.push({ ...makeNote(2, 'b', 'Second body'), category: 'Projects', favorite: true })
		mocks.notes[0].content = applyMetadata(mocks.notes[0].content, mocks.notes[0], { color: 'rose', 'order-other': '1@2026-12-22T09:00:00.000Z' })
		const before = mocks.notes.map((note) => ({ ...note, document: readDocument(note.content) }))
		mocks.get.mockImplementation(async (url) => ({ data: { ...mocks.notes.find((note) => url.split('?')[0].endsWith('/' + note.id)) } }))
		mocks.put.mockImplementation(async (url, data) => {
			const note = mocks.notes.find((item) => url.split('?')[0].endsWith('/' + item.id))
			return { data: { ...note, content: data.content, etag: 'new-' + note.id } }
		})
		expect(await setBoardColors([1, 2, 1], 'sage')).toEqual({ updated: [1, 2], failed: [] })
		expect(mocks.put.mock.calls.map(([, data, options]) => [data.preserveModified, options.headers['If-Match']])).toEqual([[true, '"a"'], [true, '"b"']])
		for (const [index, note] of mocks.notes.entries()) {
			const document = readDocument(note.content)
			expect(document.body).toBe(before[index].document.body)
			expect(document.meta.color).toBe('sage')
			for (const key of ['created-at', 'modified-at', 'reordered-at', 'order-other', 'order-favorite']) {
				expect(document.meta[key]).toBe(before[index].document.meta[key])
			}
			for (const key of ['category', 'favorite', 'modified']) {
				expect(note[key]).toBe(before[index][key])
			}
		}
	})

	it('continues a bulk color change after a failure and skips protected notes', async () => {
		mocks.notes.push(makeNote(2, 'b'), { ...makeNote(3, 'c'), readonly: true }, makeNote(4, 'd'))
		mocks.pending[4] = { favorite: true }
		mocks.get.mockImplementation(async (url) => ({ data: { ...mocks.notes.find((note) => url.split('?')[0].endsWith('/' + note.id)) } }))
		mocks.put.mockRejectedValueOnce({ response: { status: 423 } }).mockImplementationOnce(async (_url, data) => ({ data: { ...mocks.notes[1], content: data.content } }))
		expect(await setBoardColors([1, 2, 3, 4], 'aqua')).toEqual({ updated: [2], failed: [1, 3, 4] })
		expect(mocks.get).toHaveBeenCalledTimes(2)
		expect(readDocument(mocks.notes[0].content).meta.color).toBe('default')
		expect(readDocument(mocks.notes[1].content).meta.color).toBe('aqua')
		expect(readDocument(mocks.notes[2].content).meta.color).toBe('default')
	})

	it('does not rewrite an already selected default color or send an invalid color', async () => {
		mocks.get.mockResolvedValue({ data: { ...mocks.notes[0] } })
		expect(await setBoardColors([1], '')).toEqual({ updated: [1], failed: [] })
		expect(await setBoardColors([1], 'not-a-board-color')).toEqual({ updated: [], failed: [1] })
		expect(mocks.get).toHaveBeenCalledTimes(1)
		expect(mocks.put).not.toHaveBeenCalled()
	})

	it('moves a note through the native category endpoint while retaining body, creation, color and order', async () => {
		const note = mocks.notes[0]
		note.content = applyMetadata(note.content, note, { color: 'sky', 'order-other': '1@2026-12-22T09:00:00.000Z' })
		const before = readDocument(note.content)
		const remote = { ...note, category: 'Projects/2026', etag: 'moved' }
		mocks.get.mockResolvedValue({ data: remote })
		mocks.put.mockResolvedValueOnce({ data: remote.category }).mockImplementationOnce(async (_url, data) => ({
			data: { ...remote, content: data.content, etag: 'updated' },
		}))
		expect(await moveBoardCategories([1], remote.category)).toEqual({ moved: [1], failed: [] })
		expect(mocks.put.mock.calls[0]).toEqual(['apps/notes/notes/1/category', { category: remote.category }])
		expect(mocks.notes[0].category).toBe(remote.category)
		const after = readDocument(mocks.notes[0].content)
		expect(after.body).toBe(before.body)
		for (const key of ['created-at', 'color', 'order-other', 'reordered-at']) {
			expect(after.meta[key]).toEqual(before.meta[key])
		}
	})

	it('deduplicates and skips already moved notes, continuing after a locked note', async () => {
		mocks.notes[0].category = 'Target'
		mocks.notes.push(makeNote(2, 'b'), { ...makeNote(3, 'c'), readonly: true }, makeNote(4, 'd'), makeNote(5, 'e'))
		mocks.pending[4] = { favorite: true }
		mocks.put.mockRejectedValueOnce({ response: { status: 423 } }).mockResolvedValueOnce({ data: 'Target' })
		const remote = { ...mocks.notes[4], category: 'Target' }
		mocks.get.mockResolvedValue({ data: remote })
		mocks.put.mockImplementationOnce(async (_url, data) => ({ data: { ...remote, content: data.content } }))
		expect(await moveBoardCategories([1, 1, 2, 3, 4, 5], 'Target')).toEqual({ moved: [1, 5], failed: [2, 3, 4] })
		expect(mocks.put.mock.calls.filter(([url]) => url.endsWith('/category')).map(([url]) => url)).toEqual([
			'apps/notes/notes/2/category',
			'apps/notes/notes/5/category',
		])
		expect(mocks.notes[1].category).toBe('')
		expect(mocks.notes[4].category).toBe('Target')
	})

	it('never sends moves for invalid category paths', async () => {
		expect(await moveBoardCategories([1], 'A/../B')).toEqual({ moved: [], failed: [1] })
		expect(mocks.put).not.toHaveBeenCalled()
	})

	it('refreshes native file creation dates from the index without requesting unchanged bodies', async () => {
		mocks.notes[0].created = 100
		mocks.get.mockResolvedValueOnce({ data: [{ ...mocks.notes[0], content: undefined, created: 200 }] })
		await loadBoardDocuments()
		expect(mocks.notes[0].created).toBe(200)
		expect(mocks.get).toHaveBeenCalledTimes(1)
	})

	it('cancels a favorite change before the two-second deadline', async () => {
		toggleBoardFavorite(1)
		expect(mocks.pending[1].favorite).toBe(true)
		expect(mocks.notes[0].favorite).toBe(false)
		await vi.advanceTimersByTimeAsync(1999)
		expect(mocks.put).not.toHaveBeenCalled()
		toggleBoardFavorite(1)
		await vi.advanceTimersByTimeAsync(100)
		expect(mocks.pending[1]).toBeUndefined()
		expect(mocks.put).not.toHaveBeenCalled()
		expect(mocks.notes[0].favorite).toBe(false)
	})

	it('updates the native favorite after the deadline rather than a Markdown field', async () => {
		const content = mocks.notes[0].content
		mocks.put.mockResolvedValue({ data: true })
		toggleBoardFavorite(1)
		await vi.advanceTimersByTimeAsync(2000)
		expect(mocks.put).toHaveBeenCalledExactlyOnceWith('apps/notes/notes/1/favorite', { favorite: true })
		expect(mocks.notes[0].favorite).toBe(true)
		expect(mocks.notes[0].content).toBe(content)
		expect(mocks.pending[1]).toBeUndefined()
	})

	it('writes a color against the latest ETag, and retries with the new server text after 412', async () => {
		const first = makeNote(1, 'a')
		const second = makeNote(1, 'b', 'Android edit')
		mocks.get.mockResolvedValueOnce({ data: first }).mockResolvedValueOnce({ data: second })
		mocks.put.mockRejectedValueOnce({ response: { status: 412 } }).mockImplementationOnce(async (_url, data) => ({
			data: { ...second, content: data.content, etag: 'c' },
		}))
		await setBoardColor(1, 'sky')
		expect(mocks.put).toHaveBeenCalledTimes(2)
		const [, data, options] = mocks.put.mock.calls[1]
		expect(options.headers['If-Match']).toBe('"b"')
		expect(data.preserveModified).toBe(true)
		expect(readDocument(data.content).body).toBe('Android edit')
		expect(readDocument(data.content).meta.color).toBe('sky')
	})

	it('only downloads the changed document from the body-less index', async () => {
		mocks.notes.push(makeNote(2, 'old'))
		const remote = makeNote(2, 'new', 'Changed')
		const index = [mocks.notes[0], remote].map((note) => ({
			id: note.id,
			etag: note.etag,
			title: note.title,
			modified: note.modified,
			favorite: note.favorite,
			readonly: note.readonly,
		}))
		mocks.get.mockResolvedValueOnce({ data: index }).mockResolvedValueOnce({ data: remote })
		await loadBoardDocuments()
		expect(mocks.get.mock.calls.map(([url]) => url)).toEqual([
			'apps/notes/api/v1/notes?exclude=content',
			'apps/notes/notes/2?trackView=0',
		])
		expect(mocks.notes[0].etag).toBe('a')
		expect(readDocument(mocks.notes[1].content).body).toBe('Changed')
	})
})
