/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { hasPendingNoteChanges } from './Util.js'

export function canMoveBoardNote(note) {
	return !!note && !note.readonly && !note.error && !hasPendingNoteChanges(note)
}

export function canDeleteBoardNote(note) {
	return canMoveBoardNote(note) && note.deletable === true
}

/**
 * Reject paths the native Notes endpoint would silently normalize.
 *
 * @param {string} category - Native Notes category path, or an empty string.
 */
export function validBoardCategory(category) {
	return typeof category === 'string' && (category === '' || category.split('/').every((part) => part && part === part.trim() && !part.startsWith('.') && !/[\\:*?"<>|\n\r\t]/.test(part)))
}
