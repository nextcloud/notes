/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useNotesStore } from '../stores/notes.js'

describe('notes store updateNote', () => {
	let store

	beforeEach(() => {
		setActivePinia(createPinia())
		store = useNotesStore()
		store.updateNote({
			id: 1,
			title: 'A note',
			category: '',
			internalPath: '/Notes/A note.md',
			readonly: false,
			deletable: true,
		})
	})

	it('keeps unsaved and conflicted notes when a background index no longer contains them', () => {
		store.updateNote({ id: 2, title: 'Deleted elsewhere' })
		store.updateNote({ id: 3, title: 'Conflict' })
		store.setNoteAttribute({ noteId: 1, attribute: 'unsaved', value: true })
		store.setNoteAttribute({ noteId: 3, attribute: 'conflict', value: { content: 'Remote' } })
		store.updateNotes({ noteIds: [], notes: [] })
		expect(store.notes.map((note) => note.id)).toEqual([1, 3])
	})

	it('takes the path a moved note reports', () => {
		store.updateNote({ id: 1, category: 'Work', internalPath: '/Notes/Work/A note.md' })

		expect(store.getNote(1).internalPath).toBe('/Notes/Work/A note.md')
	})

	it('takes the read-only marker an update reports', () => {
		store.updateNote({ id: 1, readonly: true })

		expect(store.getNote(1).readonly).toBe(true)
	})

	it('keeps the path and permissions when an update carries neither', () => {
		store.updateNote({ id: 1, title: 'Renamed' })

		expect(store.getNote(1).internalPath).toBe('/Notes/A note.md')
		expect(store.getNote(1).readonly).toBe(false)
		expect(store.getNote(1).deletable).toBe(true)
		expect(store.getNote(1).title).toBe('Renamed')
	})
	it('takes the deletion permission from a new server response', () => {
		store.updateNote({ id: 1, deletable: false })
		expect(store.getNote(1).deletable).toBe(false)
	})
})
