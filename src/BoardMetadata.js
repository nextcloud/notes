/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { hasPendingNoteChanges } from './Util.js'

const HEADER = /^<!-- ncnotes:metadata v1\r?\n([\s\S]*?)\r?\n-->(?:\r?\n){2}/
const FIELDS = ['created-by', 'created-at', 'modified-at', 'reordered-at', 'color', 'color-at', 'order-other', 'order-favorite']
const TIME_FIELDS = ['created-at', 'modified-at', 'reordered-at', 'color-at']
const COLOR = /^[a-z0-9_-]{1,32}$/

export const SECTION = (favorite) => favorite ? 'order-favorite' : 'order-other'
export const instant = (ms) => Number.isSafeInteger(ms) && ms > 0 && ms <= 253402300799999 ? new Date(ms).toISOString() : 'unknown'
export function time(value) {
	// An ISO instant must include its UTC offset; never invent a time zone for historical dates.
	if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) {
		return 0
	}
	const day = value.slice(0, 10)
	const dayMs = Date.parse(day + 'T00:00:00Z')
	if (!Number.isFinite(dayMs) || new Date(dayMs).toISOString().slice(0, 10) !== day) {
		return 0
	}
	const ms = Date.parse(value)
	return Number.isSafeInteger(ms) && ms > 0 ? ms : 0
}
const seconds = (value) => Number.isSafeInteger(value) && value > 0 && value <= 253402300799 ? value * 1000 : 0
const defaultMetadata = () => Object.fromEntries(FIELDS.map((key) => [key, key.startsWith('order-') ? 'auto' : key === 'color' ? 'default' : 'unknown']))

export function orderRecord(raw) {
	if (raw === 'auto') {
		return { slot: null, at: 0 }
	}
	const parts = raw?.split('@')
	if (parts?.length !== 2 || !time(parts[1])) {
		return null
	}
	if (parts[0] === 'auto') {
		return { slot: null, at: time(parts[1]) }
	}
	const slot = Number(parts[0])
	return /^\d+$/.test(parts[0]) && Number.isSafeInteger(slot) && slot <= 2147483647 ? { slot, at: time(parts[1]) } : null
}

// Parse a complete file. An unsupported reserved header is never rewritten.
export function readDocument(content, note = {}) {
	if (typeof content !== 'string') {
		return null
	}
	const meta = defaultMetadata()
	let body = content
	let managed = false
	if (body.startsWith('<!-- ncnotes:metadata')) {
		const match = HEADER.exec(body)
		if (!match) {
			return null
		}
		const seen = new Set()
		for (const line of match[1].split(/\r?\n/)) {
			const index = line.indexOf('=')
			const key = line.slice(0, index)
			const value = line.slice(index + 1)
			if (index < 1 || !/^[a-z][a-z0-9-]{0,63}$/.test(key) || seen.has(key) || value.includes('--')) {
				return null
			}
			seen.add(key)
			meta[key] = value
		}
		if (TIME_FIELDS.some((key) => meta[key] !== 'unknown' && !time(meta[key]))) {
			return null
		}
		if (!COLOR.test(meta.color) || !orderRecord(meta['order-other']) || !orderRecord(meta['order-favorite'])) {
			return null
		}
		body = body.slice(match[0].length)
		managed = true
	}
	meta['created-at'] = instant(time(meta['created-at']) || (meta['created-date'] ? 0 : seconds(note.created)))
	meta['modified-at'] = instant(Math.max(time(meta['modified-at']), seconds(note.modified)))
	return { body, meta, managed }
}

export function writeDocument(body, meta) {
	const keys = [...FIELDS, ...Object.keys(meta).filter((key) => !FIELDS.includes(key)).sort()]
	return '<!-- ncnotes:metadata v1\n' + keys.map((key) => key + '=' + meta[key]).join('\n') + '\n-->\n\n' + body
}

export function visibleBody(content) {
	return readDocument(content)?.body ?? content ?? ''
}

export function createDocument(content, now = Date.now()) {
	const doc = readDocument(content)
	if (!doc) {
		return content
	}
	return writeDocument(doc.body, { ...doc.meta, 'created-by': 'web', 'created-at': instant(now), 'modified-at': instant(now) })
}

// A conflict copy is a new web note, never a second reservation of the original slots.
export function conflictCopyDocument(content, now = Date.now()) {
	const doc = readDocument(content)
	if (!doc) {
		return content
	}
	const meta = { ...doc.meta }
	delete meta['created-date']
	return writeDocument(doc.body, {
		...meta,
		'created-by': 'web',
		'created-at': instant(now),
		'modified-at': instant(now),
		'reordered-at': 'unknown',
		'order-other': 'auto',
		'order-favorite': 'auto',
	})
}

export function editDocument(previous, edited, note, now = Date.now()) {
	const doc = readDocument(previous, note)
	if (!doc) {
		return edited
	}
	return writeDocument(visibleBody(edited), { ...doc.meta, 'modified-at': instant(Math.max(now, time(doc.meta['modified-at']) + 1)) })
}

// Immutable creation date, including date-only metadata; never use modified.
export function creationTime(note, doc = readDocument(note.content)) {
	// Match Android: the shared original creation date takes priority over
	// filesystem birth time (which may be the import or copy date).
	const exact = time(doc?.meta['created-at'])
	if (exact) {
		return exact
	}
	const day = doc?.meta['created-date']
	if (typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day)) {
		const ms = Date.parse(day + 'T00:00:00Z')
		if (Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day) {
			return ms
		}
	}
	return seconds(note.created) || null
}

export function placement(note, doc = readDocument(note.content)) {
	const record = doc ? orderRecord(doc.meta[SECTION(Boolean(note.favorite))]) : null
	return record?.slot === null ? null : record
}

export function colorFor(note) {
	const color = readDocument(note.content, note)?.meta.color
	return color === 'default' ? '' : color ?? ''
}

// Only fields represented by a proposed metadata change are sent to the server.
export function applyMetadata(content, note, fields) {
	const doc = readDocument(content, note)
	if (!doc) {
		return null
	}
	return writeDocument(doc.body, { ...doc.meta, ...fields })
}

function laterRecord(a, b) {
	const left = orderRecord(a)
	const right = orderRecord(b)
	const canonical = (record) => record.at ? (record.slot ?? 'auto') + '@' + instant(record.at) : 'auto'
	if (left.at !== right.at) {
		return canonical(left.at > right.at ? left : right)
	}
	return canonical(left) >= canonical(right) ? canonical(left) : canonical(right)
}

// Merge independent order records (including resets) and color revisions.
export function mergeDocuments(local, remote, body, remoteNote = {}) {
	const l = readDocument(local)
	const r = readDocument(remote)
	if (!l || !r) {
		return null
	}
	const a = l.meta
	const b = r.meta
	// A persisted creation date is more trustworthy than a storage birth time.
	const creation = time(b['created-at']) || time(a['created-at'])
		|| (b['created-date'] || a['created-date'] ? 0 : seconds(remoteNote.created))
	const localColor = time(a['color-at']) !== time(b['color-at'])
		? time(a['color-at']) > time(b['color-at'])
		: (a.color === 'default' ? '' : a.color) >= (b.color === 'default' ? '' : b.color)
	return writeDocument(body, {
		...a,
		...b,
		'created-by': b['created-by'] !== 'unknown' ? b['created-by'] : a['created-by'],
		'created-at': instant(creation),
		'modified-at': instant(Math.max(time(a['modified-at']), time(b['modified-at']), seconds(remoteNote.modified))),
		'reordered-at': instant(Math.max(time(a['reordered-at']), time(b['reordered-at']))),
		color: localColor ? a.color : b.color,
		'color-at': localColor ? a['color-at'] : b['color-at'],
		'order-other': laterRecord(a['order-other'], b['order-other']),
		'order-favorite': laterRecord(a['order-favorite'], b['order-favorite']),
	})
}

// Only merge texts if both agree, or one still matches the common ancestor.
export function mergeConcurrentDocuments(local, remote, reference, remoteNote = {}) {
	if (typeof reference !== 'string') {
		return null
	}
	const localBody = visibleBody(local)
	const remoteBody = visibleBody(remote)
	const base = visibleBody(reference)
	if (localBody === remoteBody || remoteBody === base) {
		return mergeDocuments(local, remote, localBody, remoteNote)
	}
	if (localBody === base) {
		return mergeDocuments(local, remote, remoteBody, remoteNote)
	}
	return null
}

export function placementTime(notes, now = Date.now()) {
	let latest = now - 1
	for (const note of notes) {
		const doc = readDocument(note.content)
		latest = Math.max(latest, creationTime(note, doc) ?? 0)
		if (!doc) {
			continue
		}
		latest = Math.max(latest, orderRecord(doc.meta['order-other']).at, orderRecord(doc.meta['order-favorite']).at)
	}
	return Math.max(now, latest + 1)
}

// Compare the version of the cached full document, not its modification date alone.
export function needsDocumentDownload(summary, note) {
	if (hasPendingNoteChanges(note)) {
		return false
	}
	return !note?.reference || typeof note.content !== 'string' || note.error
		|| !summary.etag || summary.etag !== note.etag
		|| ['title', 'category', 'favorite', 'modified', 'readonly', 'deletable'].some((key) => summary[key] !== undefined && summary[key] !== note[key])
}

// A color change has its own revision clock; no order timestamp is modified.
export function colorChange(note, color, now = Date.now()) {
	const doc = readDocument(note.content)
	if (!doc || doc.meta.color === (color || 'default')) {
		return null
	}
	return { color: color || 'default', 'color-at': instant(Math.max(now, time(doc.meta['color-at']) + 1)) }
}

// Only a changed editor body is queued. Retain the original reference for ETag conflict handling.
export function prepareDraftSave(draft, current, now = Date.now()) {
	if (!draft || !current || current.deleting || current.readonly || draft.body === visibleBody(draft.base.content)) {
		return null
	}
	return {
		...current,
		content: editDocument(current.content, draft.body, current, now),
		etag: draft.base.etag,
		reference: draft.base,
		unsaved: true,
	}
}
