/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { describe, expect, it } from 'vitest'
import { canMoveBoardNote, validBoardCategory } from '../BoardCategories.js'

describe('board category selection', () => {
	it.each(['', 'Home', 'Haus/Renovierung', 'Überblick', 'Projekte/2026'])('accepts native category paths: %s', (category) => {
		expect(validBoardCategory(category)).toBe(true)
	})

	it.each([null, 'A//B', '/A', 'A/', 'A/../B', '.hidden', ' A', 'A/ B', 'A\\B', 'A:B', 'A\nB'])('rejects invalid category paths: %s', (category) => {
		expect(validBoardCategory(category)).toBe(false)
	})

	it('allows healthy notes but not notes with pending local changes or errors', () => {
		expect(canMoveBoardNote({ id: 1 })).toBe(true)
		expect(canMoveBoardNote(null)).toBe(false)
		for (const attribute of ['readonly', 'unsaved', 'deleting', 'error', 'conflict', 'saveError']) {
			expect(canMoveBoardNote({ id: 1, [attribute]: true })).toBe(false)
		}
	})
})
