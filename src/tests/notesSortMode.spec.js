/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAppStore } from '../stores/app.js'
import { useNotesStore } from '../stores/notes.js'

describe('notes store sort mode', () => {
	let store
	let app

	beforeEach(() => {
		setActivePinia(createPinia())
		store = useNotesStore()
		app = useAppStore()
		app.setSettings({})
		store.updateNote({ id: 1, title: 'Banana', category: '', modified: 100, favorite: false })
		store.updateNote({ id: 2, title: 'apple', category: 'Work', modified: 300, favorite: false })
		store.updateNote({ id: 3, title: 'Cherry', category: '', modified: 200, favorite: true })
	})

	const titles = () => store.getFilteredNotes().map((note) => note.title)

	it('lists favorites first, then the newest notes by default', () => {
		expect(titles()).toEqual(['Cherry', 'apple', 'Banana'])
	})

	it('lists favorites first, then all notes alphabetically when the title sort mode is set', () => {
		app.setSettings({ sortMode: 'title' })

		expect(titles()).toEqual(['Cherry', 'apple', 'Banana'])
	})

	it('ignores the subcategory grouping in the title sort mode', () => {
		store.updateNote({ id: 4, title: 'Aardvark', category: 'Work/Sub', modified: 50, favorite: false })
		store.setSelectedCategory('Work')
		app.setSettings({ sortMode: 'title' })

		expect(titles()).toEqual(['Aardvark', 'apple'])
	})
})
