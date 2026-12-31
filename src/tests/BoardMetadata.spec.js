import assert from 'node:assert/strict'
/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
import { describe, it } from 'vitest'
import { applyMetadata, colorChange, conflictCopyDocument, createDocument, creationTime, editDocument, instant, mergeConcurrentDocuments, mergeDocuments, needsDocumentDownload, prepareDraftSave, readDocument, visibleBody } from '../BoardMetadata.js'
import { planMetadataMove, planMetadataReset, previewMetadataMove, sortMetadataBoard } from '../BoardPreferences.js'

const t0 = Date.parse('2026-12-19T10:00:00.000Z')
const t1 = t0 + 1000
const t2 = t1 + 1000
const t3 = t2 + 1000

function note(id, modified, created = modified, favorite = false) {
	return { id, modified: modified / 1000, favorite, content: createDocument('Text ' + id, created) }
}
function patch(item, fields) {
	return { ...item, content: applyMetadata(item.content, item, fields) }
}
const ids = (items) => sortMetadataBoard(items).map((item) => item.id)

describe('shared Markdown metadata v1', () => {
	it('does not replace the original creation metadata with a later storage timestamp when a header was removed', () => {
		const local = createDocument('Text', t0)
		const merged = mergeDocuments(local, 'Text', 'Text', { created: t3 / 1000 })
		assert.equal(readDocument(merged).meta['created-at'], instant(t0))
		const dated = '<!-- ncnotes:metadata v1\ncreated-date=2020-03-19\n-->\n\nText'
		const restored = mergeDocuments(dated, 'Text', 'Text', { created: t3 / 1000 })
		assert.equal(creationTime({ content: restored, created: t3 / 1000 }), Date.parse('2020-03-19T00:00:00Z'))
	})

	it('merges equal concurrent text edits and independent metadata, not differing text edits', () => {
		const base = createDocument('Original', t0)
		const local = applyMetadata(editDocument(base, 'Same', {}, t1), {}, { color: 'sage', 'color-at': instant(t1) })
		const remote = applyMetadata(editDocument(base, 'Same', {}, t2), {}, { 'order-other': '1@' + instant(t2) })
		const combined = readDocument(mergeConcurrentDocuments(local, remote, base))
		assert.equal(combined.body, 'Same')
		assert.equal(combined.meta.color, 'sage')
		assert.equal(combined.meta['order-other'], '1@' + instant(t2))
		assert.equal(mergeConcurrentDocuments(local, editDocument(base, 'Different', {}, t2), base), null)
		assert.equal(mergeConcurrentDocuments(local, remote, undefined), null)
	})

	it('writes a single header with true origin and preserves body bytes', () => {
		const body = '# Title\r\n\r\n- [ ] Test\n\n'
		const content = createDocument(body, t0)
		const doc = readDocument(content)
		assert.equal(doc.body, body)
		assert.equal(doc.meta['created-by'], 'web')
		assert.equal(doc.meta['created-at'], instant(t0))
		assert.equal(doc.meta['modified-at'], instant(t0))
		assert.equal(doc.meta['reordered-at'], 'unknown')
		const edited = editDocument(content, 'New text', {}, t1)
		assert.equal(readDocument(edited).meta['created-at'], instant(t0))
		assert.equal(readDocument(edited).meta['modified-at'], instant(t1))
		assert.equal(visibleBody(edited), 'New text')
	})
	it('uses known API dates on active edits and leaves raw comments alone', () => {
		const previous = '---\ncreated: 2020-03-19\n---\nOld text\n\n<!-- ncnotes:color=sage -->'
		const doc = readDocument(previous, { modified: t2 / 1000, created: t1 / 1000 })
		assert.equal(doc.body, previous)
		assert.equal(doc.meta['created-at'], instant(t1))
		assert.equal(doc.meta['created-by'], 'unknown')
		assert.equal(doc.meta['modified-at'], instant(t2))
		assert.equal(doc.meta.color, 'default')
		assert.equal(readDocument('Old text').meta['created-at'], 'unknown')
		assert.equal(visibleBody(previous), previous)
	})
	it('supports V1 only and never modifies unsupported metadata on a color change', () => {
		const v1 = createDocument('Text\r\n', t0)
		assert.equal(readDocument(v1).managed, true)
		const old = v1.replace('metadata v1', 'metadata v3')
		assert.equal(readDocument(old), null)
		assert.equal(visibleBody(old), old)
		assert.equal(applyMetadata(old, {}, { color: 'sage' }), null)
	})
	it('skips unchanged cached bodies and detects changes even at the same timestamp', () => {
		const cached = { ...note(1, t1), etag: 'a', reference: { etag: 'a' }, readonly: false }
		const summary = { id: 1, etag: 'a', modified: cached.modified, favorite: false, readonly: false }
		assert.equal(needsDocumentDownload(summary, cached), false)
		assert.equal(needsDocumentDownload({ ...summary, etag: 'b' }, cached), true)
		assert.equal(needsDocumentDownload({ ...summary, etag: '' }, cached), true)
		assert.equal(needsDocumentDownload(summary, null), true)
		assert.equal(needsDocumentDownload(summary, { ...cached, content: undefined }), true)
		assert.equal(needsDocumentDownload({ ...summary, etag: 'b' }, { ...cached, unsaved: true }), false)
	})
	it('preserves independent order and color and honors reset timestamps', () => {
		const base = createDocument('Text', t0)
		const local = applyMetadata(base, {}, { 'order-other': '1@' + instant(t1), 'reordered-at': instant(t1), color: 'sage', 'color-at': instant(t1) })
		const remote = applyMetadata(base, {}, { 'order-favorite': '0@' + instant(t2), 'reordered-at': instant(t2) })
		const merged = mergeDocuments(local, remote, 'Remote edit')
		const doc = readDocument(merged)
		assert.equal(doc.body, 'Remote edit')
		assert.equal(doc.meta['order-other'], '1@' + instant(t1))
		assert.equal(doc.meta['order-favorite'], '0@' + instant(t2))
		assert.equal(doc.meta['reordered-at'], instant(t2))
		assert.equal(doc.meta.color, 'sage')
		const reset = applyMetadata(merged, {}, { 'order-other': 'auto@' + instant(t3) })
		assert.equal(readDocument(mergeDocuments(local, reset, 'Text')).meta['order-other'], 'auto@' + instant(t3))
	})
	it('keeps fixed slots while edits and favorite transfers do not count as new creations', () => {
		const a = note(1, t0)
		const b = note(2, t1)
		const c = note(3, t2)
		const [move] = planMetadataMove([a, b, c], 1, 2, false, t3)
		const placed = patch(a, move.fields)
		assert.deepEqual(ids([placed, b, c]), [3, 1, 2])
		assert.deepEqual(ids([placed, { ...b, modified: (t3 + 10) / 1000 }, c]), [3, 1, 2])
		const newNote = note(4, t3 + 100, t3 + 100)
		assert.deepEqual(ids([placed, b, c, newNote]), [4, 3, 1, 2])
		const starred = patch({ ...placed, favorite: true }, { 'order-favorite': '0@' + instant(t3) })
		assert.deepEqual(ids([starred, b, c]), [1, 3, 2])
		assert.deepEqual(ids([{ ...starred, favorite: false }, b, c]), [3, 1, 2])
		const reset = patch(placed, planMetadataReset(placed, t3 + 1)[0].fields)
		assert.deepEqual(ids([reset, b, c]), [3, 2, 1])
	})
	it('keeps automatic order stable on text and color edits and uses known API or date-only creation', () => {
		const a = note(1, t3, t1)
		const b = note(2, t0, t2)
		const c = note(3, t2, t0)
		assert.deepEqual(ids([a, b, c]), [2, 1, 3])
		const edited = { ...c, modified: (t3 + 100) / 1000, content: editDocument(c.content, 'Edited', c, t3 + 100) }
		assert.deepEqual(ids([patch(a, { color: 'sage' }), b, edited]), [2, 1, 3])
		const raw = { id: 4, content: 'Raw', created: t3 / 1000, modified: 1 }
		const dated = { id: 5, content: '<!-- ncnotes:metadata v1\ncreated-date=2024-01-01\n-->\n\nOld note', modified: 9999999999 }
		const unknown = { id: 6, content: 'Unknown', modified: 9999999999 }
		assert.deepEqual(ids([unknown, dated, raw, a]), [4, 1, 5, 6])
	})
	it('matches Android: original Markdown creation date wins over filesystem birth time', () => {
		const older = { ...note(1, t0, t3), created: t0 / 1000 }
		const newest = { ...note(2, t1, t0), created: t3 / 1000, category: '' }
		const middle = { ...note(3, t3, t2), created: t1 / 1000 }
		const starred = patch({ ...newest, favorite: true }, { 'order-favorite': '0@' + instant(t3) })
		assert.equal(creationTime(newest), t0)
		assert.equal(creationTime({ ...newest, created: 0 }), t0)
		assert.deepEqual(ids([older, newest, middle]), [1, 3, 2])
		assert.deepEqual(ids([{ ...starred, favorite: false }, older, middle]), [1, 3, 2])
		assert.deepEqual(ids([older, middle, patch(newest, { 'order-other': '2@' + instant(t3) })]), [1, 3, 2])
		assert.deepEqual(ids([older, { ...middle, created: older.created }]), [1, 3])
	})

	it('restores a recent uncategorized automatic note after it leaves favorites', () => {
		const older = { ...note(1, t0), category: 'Work' }
		const newest = { ...note(2, t2), category: '' }
		const middle = { ...note(3, t1), category: 'Home' }
		const starred = { ...newest, favorite: true }
		assert.deepEqual(ids([older, newest, middle]), [2, 3, 1])
		assert.deepEqual(ids([older, starred, middle]), [2, 3, 1])
		assert.deepEqual(ids(JSON.parse(JSON.stringify([older, { ...starred, favorite: false }, middle]))), [2, 3, 1])
	})

	it('restores the other-section placement rather than the favorite placement', () => {
		const older = note(1, t0)
		const middle = note(2, t1)
		const newest = patch({ ...note(3, t2), category: '', favorite: true }, {
			'order-other': '1@' + instant(t3),
			'order-favorite': '0@' + instant(t3),
		})
		assert.deepEqual(ids([newest, older, middle]), [3, 2, 1])
		assert.deepEqual(ids([{ ...newest, favorite: false }, older, middle]), [2, 3, 1])
	})

	it('uses the known server creation date for uncategorized plain Markdown after unfavoriting', () => {
		const older = note(1, t0)
		const newest = { id: 2, category: '', content: 'Plain Markdown', created: t2 / 1000, modified: t0 / 1000, favorite: true }
		assert.deepEqual(ids([older, { ...newest, favorite: false }]), [2, 1])
		assert.deepEqual(ids([older, { ...newest, created: undefined, favorite: false }]), [1, 2])
	})

	it('keeps earlier fixed slots when a new card arrives, after reload and another drag', () => {
		let board = [note(1, t0), note(2, t3), note(6, t2), note(7, t1)]
		const applyChanges = (items, changes) => items.map((item) => {
			const change = changes.find((entry) => entry.id === item.id)
			return change ? patch(item, change.fields) : item
		})
		board = applyChanges(board, planMetadataMove(board, 1, 6, false, t3 + 1))
		assert.deepEqual(ids(board), [2, 1, 6, 7])
		board = JSON.parse(JSON.stringify([...board, note(8, t3 + 10, t3 + 10)]))
		assert.deepEqual(ids(board), [8, 2, 1, 6, 7])
		board = applyChanges(board, planMetadataMove(board, 7, 8, false, t3 + 11))
		assert.deepEqual(ids(board), [7, 8, 1, 2, 6])
		assert.equal(readDocument(board.find((item) => item.id === 1).content).meta['reordered-at'], instant(t3 + 1))
		assert.deepEqual(ids(board.filter((item) => item.id !== 8 && item.id !== 2)), [7, 1, 6])
	})
	it('retains unknown fields, refuses unsupported formats and does not strip fenced examples', () => {
		const content = createDocument('Text', t0).replace('\n-->', '\nfuture-field=example\n-->')
		assert.equal(readDocument(editDocument(content, 'Edit', {}, t1)).meta['future-field'], 'example')
		assert.equal(readDocument(content.replace('v1', 'v99')), null)
		const fenced = '```markdown\nExample\n\n<!-- ncnotes:color=sage -->'
		assert.equal(visibleBody(fenced), fenced)
	})
})

describe('Android/Web interoperability', () => {
	it('previews the exact committed sort without writing the document or modifying the input', () => {
		const notes = [note(1, t0), note(2, t1), note(3, t2)]
		const before = JSON.stringify(notes)
		const changes = planMetadataMove(notes, 1, 2, false, t3)
		const preview = previewMetadataMove(notes, changes)
		assert.deepEqual(preview.map((item) => item.id), [3, 1, 2])
		assert.equal(JSON.stringify(notes), before)
		assert.deepEqual(ids(notes), [3, 2, 1])
		const persisted = notes.map((item) => {
			const change = changes.find((entry) => entry.id === item.id)
			return change ? patch(item, change.fields) : item
		})
		assert.deepEqual(ids(persisted), preview.map((item) => item.id))
	})
	it('respects a later Android color revision even if the web clock is slow', () => {
		const item = patch(note(1, t0), { color: 'sky', 'color-at': instant(t3) })
		assert.equal(colorChange(item, 'sky', t1), null)
		const fields = colorChange(item, 'rose', t1)
		assert.equal(fields['color-at'], instant(t3 + 1))
		const doc = readDocument(patch(item, fields).content)
		assert.equal(doc.meta['modified-at'], instant(t0))
		assert.equal(doc.meta['reordered-at'], 'unknown')
	})
	it('keeps the original base for conflict resolution and retains recent color edits', () => {
		const base = { ...note(1, t0), etag: 'a' }
		const current = { ...patch(base, { color: 'sky', 'color-at': instant(t2) }), etag: 'b' }
		assert.equal(prepareDraftSave(null, current, t3), null)
		assert.equal(prepareDraftSave({ base, body: visibleBody(base.content) }, current, t3), null)
		const update = prepareDraftSave({ base, body: 'Changed' }, current, t3)
		assert.equal(update.etag, 'a')
		assert.equal(update.reference.content, base.content)
		assert.equal(visibleBody(update.content), 'Changed')
		assert.equal(readDocument(update.content).meta.color, 'sky')
		assert.equal(update.unsaved, true)
	})
	it('chooses remote unknown fields like Android and rejects invalid calendar days', () => {
		const base = createDocument('Text', t0)
		const a = applyMetadata(base, {}, { 'future-field': 'local' })
		const b = applyMetadata(base, {}, { 'future-field': 'remote' })
		assert.equal(readDocument(mergeDocuments(a, b, 'Text')).meta['future-field'], 'remote')
		assert.equal(readDocument(base.replace(instant(t0), '2026-02-31T10:00:00.000Z')), null)
	})
})

it('retains the conflicting body and color in a new note without duplicating fixed positions', () => {
	const old = patch(note(1, t0), { 'order-other': '1@' + instant(t1), 'order-favorite': '2@' + instant(t2), color: 'sky', 'created-date': '2020-01-01' })
	const copy = readDocument(conflictCopyDocument(old.content, t3))
	assert.equal(copy.body, 'Text 1')
	assert.equal(copy.meta['created-by'], 'web')
	assert.equal(copy.meta['created-at'], instant(t3))
	assert.equal(copy.meta['order-other'], 'auto')
	assert.equal(copy.meta['order-favorite'], 'auto')
	assert.equal(copy.meta['reordered-at'], 'unknown')
	assert.equal(copy.meta.color, 'sky')
	assert.equal(copy.meta['created-date'], undefined)
})
