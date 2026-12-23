/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { describe, expect, it } from 'vitest'
import { canDragCardSurface, planMetadataMove, setBoardDragData } from '../BoardPreferences.js'
import { getDraggedNoteId, isNoteDrag } from '../Util.js'

describe('board preferences', () => {
	it('arms a card drag only on empty structural surfaces, not on actual content or controls', () => {
		const element = (selector) => {
			const el = document.createElement(selector.startsWith('.') ? 'div' : selector)
			if (selector.startsWith('.')) {
				el.className = selector.slice(1)
			}
			return el
		}
		for (const surface of ['.board-card', '.board-card__header', '.board-card__body', '.board-card__preview', '.board-card__preview-content', '.board-card__footer']) {
			expect(canDragCardSurface(element(surface))).toBe(true)
		}
		for (const content of ['a', 'p', 'button', 'input', 'label', 'span', 'time', 'img', 'svg', '.board-card__title', '.board-card__task', '.board-card__status']) {
			expect(canDragCardSurface(element(content))).toBe(false)
		}
	})

	it('rejects moves between sections, deleted notes and no-ops', () => {
		const notes = [{ id: 1, modified: 10 }, { id: 2, modified: 20 }, { id: 3, modified: 30, favorite: true }, { id: 4, modified: 40, deleting: true }]
		expect(planMetadataMove(notes, 1, 3, false)).toBeNull()
		expect(planMetadataMove(notes, 1, 4, false)).toBeNull()
		expect(planMetadataMove(notes, 1, 1, false)).toBeNull()
		expect(planMetadataMove(notes, 1, 99, false)).toBeNull()
		expect(planMetadataMove(notes, 2, 1, false)).toBeNull()
	})
	it('does not expose board reordering as a category move to the existing sidebar', () => {
		const data = new Map()
		const dataTransfer = {
			setData: (key, value) => data.set(key, value),
			getData: (key) => data.get(key) ?? '',
			get types() { return [...data.keys()] },
		}
		setBoardDragData(dataTransfer, 42)
		const event = { dataTransfer }
		expect(isNoteDrag(event)).toBe(false)
		expect(getDraggedNoteId(event, () => ({ id: 42 }))).toBeNull()
		dataTransfer.setData('text/plain', '42')
		expect(isNoteDrag(event)).toBe(true)
		expect(getDraggedNoteId(event, () => ({ id: 42 }))).toBe(42)
	})
})
