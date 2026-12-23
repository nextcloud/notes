/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

const taskPattern = /^( {0,3}[-+*] +\[)([ xX])(\][ \t]+)(.*?)(?=\r?$)/
const imagePattern = /^\s*!\[([^\]]*)\]\(([^\s()]+)\)\s*$/

/**
 * Returns a bounded, plain-text preview, never interpreting note contents as HTML.
 * Only unambiguous top-level task markers are interactive.
 *
 * @param {string} content Markdown note
 * @param {number} limit maximum preview rows
 * @return {Array} preview rows with original line indices
 */
export function previewRows(content, limit = 12) {
	const rows = []
	let fence = null
	for (const [index, raw] of content.split('\n').entries()) {
		const line = raw.replace(/\r$/, '')
		const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/)
		if (fence) {
			if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) {
				fence = null
			} else if (line.trim()) {
				rows.push({ type: 'text', text: line, index })
			}
		} else if (marker) {
			fence = marker[1]
		} else if (line.trim()) {
			const task = line.match(taskPattern)
			const image = line.match(imagePattern)
			if (task) {
				rows.push({ type: 'task', checked: task[2].toLowerCase() === 'x', text: task[4], index })
			} else if (image && /\.(?:png|jpe?g|gif|webp|bmp)$/i.test(image[2]) && !/^(?:[a-z][a-z\d+.-]*:|\/)/i.test(image[2])) {
				try {
					const path = decodeURIComponent(image[2])
					if (!path.startsWith('/') && !path.split('/').includes('..') && !path.includes('\\') && !/^[a-z][a-z\d+.-]*:/i.test(path)) {
						rows.push({ type: 'image', text: image[1], path, index })
					} else {
						rows.push({ type: 'text', text: line, index })
					}
				} catch {
					rows.push({ type: 'text', text: line, index })
				}
			} else {
				rows.push({ type: 'text', text: line.replace(/^ {0,3}#{1,6}\s+/, ''), index })
			}
		}
		if (rows.length >= limit) {
			break
		}
	}
	return rows
}

// Read one extra visible row to distinguish a complete preview from a clipped one.
export function boundedPreview(content, limit = 12) {
	const rows = previewRows(content, limit + 1)
	return { rows: rows.slice(0, limit), truncated: rows.length > limit }
}

/**
 * Changes only the selected marker if the row still matches the preview.
 *
 * @param {string} content current Markdown
 * @param {object} row task row from previewRows()
 * @param {boolean} checked new state
 * @return {string|null} updated Markdown or null if stale
 */
export function togglePreviewTask(content, row, checked) {
	const current = previewRows(content, row.index + 1).find((item) => item.index === row.index)
	if (!current || current.type !== 'task' || current.text !== row.text || current.checked !== row.checked) {
		return null
	}
	const lines = content.split('\n')
	lines[row.index] = lines[row.index].replace(taskPattern, (_, start, _state, end, text) => start + (checked ? 'x' : ' ') + end + text)
	return lines.join('\n')
}
