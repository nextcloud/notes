/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { describe, expect, it } from 'vitest'
import { groupBoardNotes } from '../BoardPreferences.js'
import { boundedPreview, previewRows, togglePreviewTask } from '../BoardPreview.js'

describe('note board preview', () => {
	it('groups favorites before other notes without mutating input', () => {
		const notes = [{ id: 1, modified: 8 }, { id: 2, modified: 5, favorite: true }, { id: 3, modified: 10, favorite: true }, { id: 4, modified: 100, deleting: true }]
		const result = groupBoardNotes(notes)
		expect(result.favorites.map((note) => note.id)).toEqual([3, 2])
		expect(result.others.map((note) => note.id)).toEqual([1])
		expect(notes.map((note) => note.id)).toEqual([1, 2, 3, 4])
	})

	it('preserves order and distinguishes duplicate tasks by line', () => {
		const content = '- [ ] Milk\n- [ ] Milk\n- [x] Eggs'
		const rows = previewRows(content)
		expect(togglePreviewTask(content, rows[1], true)).toBe('- [ ] Milk\n- [x] Milk\n- [x] Eggs')
		expect(togglePreviewTask(content, rows[2], false)).toBe('- [ ] Milk\n- [ ] Milk\n- [ ] Eggs')
	})

	it('keeps CRLF and unmodified lines', () => {
		const content = 'Title\r\n- [ ] A\r\nOther\r\n'
		expect(togglePreviewTask(content, previewRows(content)[1], true)).toBe('Title\r\n- [x] A\r\nOther\r\n')
	})

	it('rejects stale changes and ignores fenced and indented code', () => {
		const content = '- [ ] A\n~~~md\n- [ ] Example\n~~~\n    - [ ] Code\n- [x] B'
		const rows = previewRows(content)
		expect(rows.filter((row) => row.type === 'task').map((row) => row.index)).toEqual([0, 5])
		expect(togglePreviewTask(content.replace('A', 'Changed'), rows[0], true)).toBeNull()
	})

	it('only resolves safe relative image paths', () => {
		const content = '![Picture](.attachments.1/My%20image.png)\n![Remote](https://example.org/a.png)\n![Other](../private.png)\n![Encoded](%2e%2e/private.png)'
		const images = previewRows(content).filter((row) => row.type === 'image')
		expect(images).toEqual([{ type: 'image', index: 0, text: 'Picture', path: '.attachments.1/My image.png' }])
		expect(previewRows(content)).toHaveLength(4)
	})

	it('marks omitted rows but not a complete preview with trailing whitespace', () => {
		const twelve = Array.from({ length: 12 }, (_, i) => 'Line ' + i).join('\n')
		expect(boundedPreview(twelve + '\n\n').truncated).toBe(false)
		const clipped = boundedPreview(twelve + '\n- [ ] More')
		expect(clipped.rows).toHaveLength(12)
		expect(clipped.truncated).toBe(true)
		expect(boundedPreview('One line')).toEqual({ rows: [{ type: 'text', text: 'One line', index: 0 }], truncated: false })
	})

	it('limits preview rows and leaves HTML as literal text', () => {
		expect(previewRows('<script>alert(1)</script>\nline\nline', 2)).toEqual([
			{ type: 'text', text: '<script>alert(1)</script>', index: 0 },
			{ type: 'text', text: 'line', index: 1 },
		])
	})
})
