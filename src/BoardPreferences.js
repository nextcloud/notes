/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { applyMetadata, creationTime, instant, placement, placementTime, readDocument, SECTION } from './BoardMetadata.js'
/** Board drags must never be treated as Notes category/file moves. */
export const BOARD_DRAG_TYPE = 'application/x-nextcloud-notes-board-order'

export function setBoardDragData(dataTransfer, id) {
	dataTransfer.effectAllowed = 'move'
	dataTransfer.setData(BOARD_DRAG_TYPE, String(id))
	// The category sidebar treats numeric text/plain as a file move.
	dataTransfer.setData('text/plain', 'Board card')
}

/**
 * Only card padding, gaps and wrapper backgrounds initiate a board drag.
 *
 * @param {Element} target - Pressed element inside the card.
 */
export function canDragCardSurface(target) {
	return target.matches('.board-card, .board-card__header, .board-card__body, .board-card__preview, .board-card__preview-content, .board-card__footer')
}

export const SYNCED_BOARD_COLORS = Object.freeze({
	sage: 'light-dark(#e2efde, #293c32)',
	sky: 'light-dark(#dfebfa, #293c51)',
	sand: 'light-dark(#f6eacf, #473b29)',
	rose: 'light-dark(#f7e2e5, #4b333c)',
	lavender: 'light-dark(#eae4f6, #3c3451)',
	aqua: 'light-dark(#ddf1ee, #243f40)',
})

function describeNote(note) {
	const document = readDocument(note.content)
	return { note, created: creationTime(note, document), placement: placement(note, document) }
}

function requestedSlot(record, group) {
	const arrivals = group.filter((item) => (item.created ?? 0) > record.at).length
	return Math.min(2147483647, record.slot + arrivals)
}

// Each section uses the same fixed-slot rules as Android.
function orderedGroup(notes, favorite) {
	const group = notes.filter((note) => !note.deleting && Boolean(note.favorite) === favorite)
		.map(describeNote)
		.sort((a, b) => (b.created ?? -Infinity) - (a.created ?? -Infinity) || b.note.id - a.note.id)
	const fixed = group.filter((item) => item.placement)
		.map((item) => ({ item, requested: requestedSlot(item.placement, group) }))
		.sort((a, b) => a.requested - b.requested || a.item.note.id - b.item.note.id)
	if (!fixed.length) {
		return group
	}
	const slots = Array(group.length).fill(null)
	let earliest = 0
	for (const [index, { item, requested }] of fixed.entries()) {
		const latest = group.length - (fixed.length - index)
		const position = Math.min(latest, Math.max(earliest, requested))
		slots[position] = item
		earliest = position + 1
	}
	const automatic = group.filter((item) => !item.placement)
	let cursor = 0
	return slots.map((item) => item ?? automatic[cursor++])
}

export function sortMetadataBoard(notes) {
	return [true, false].flatMap((favorite) => orderedGroup(notes, favorite).map((item) => item.note))
}

export function groupBoardNotes(notes) {
	const ordered = sortMetadataBoard(notes)
	return { favorites: ordered.filter((note) => note.favorite), others: ordered.filter((note) => !note.favorite) }
}

export function validBoardColor(color) {
	return color === '' || Object.hasOwn(SYNCED_BOARD_COLORS, color)
}

export function planMetadataMove(notes, from, to, after, now = Date.now()) {
	const source = notes.find((note) => note.id === from)
	const target = notes.find((note) => note.id === to)
	if (!source || !target || source.deleting || target.deleting || from === to || Boolean(source.favorite) !== Boolean(target.favorite)) {
		return null
	}
	const group = orderedGroup(notes, Boolean(source.favorite))
	const current = group.findIndex(({ note }) => note.id === from)
	let slot = group.filter(({ note }) => note.id !== from).findIndex(({ note }) => note.id === to) + Number(after)
	if (slot === current) {
		return null
	}
	const occupied = new Map(group.flatMap((item, index) => item.note.id !== from && item.placement ? [[index, item]] : []))
	while (occupied.has(slot)) {
		slot += after ? 1 : -1
	}
	if (slot < 0 || slot >= group.length || slot === current) {
		return null
	}
	const at = instant(placementTime(group.map(({ note }) => note), now))
	const section = SECTION(Boolean(source.favorite))
	const changes = []
	for (const [index, item] of occupied) {
		if (requestedSlot(item.placement, group) !== index) {
			changes.push({ id: item.note.id, fields: { [section]: index + '@' + at } })
		}
	}
	changes.push({ id: from, fields: { [section]: slot + '@' + at, 'reordered-at': at } })
	return changes
}

export function planMetadataReset(note, now = Date.now()) {
	const at = instant(placementTime([note], now))
	return [{ id: note.id, fields: { [SECTION(Boolean(note.favorite))]: 'auto@' + at, 'reordered-at': at } }]
}

// Calculate the prospective board without mutating the store or writing a file.
export function previewMetadataMove(notes, changes) {
	const fields = new Map((changes ?? []).map((change) => [change.id, change.fields]))
	return sortMetadataBoard(notes.map((note) => fields.has(note.id)
		? { ...note, content: applyMetadata(note.content, note, fields.get(note.id)) ?? note.content }
		: note))
}
