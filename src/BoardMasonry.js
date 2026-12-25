/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

export function masonryColumns(width, minWidth, gap) {
	const count = Math.max(1, Math.floor((width + gap) / (minWidth + gap)))
	return { count, width: (width - gap * (count - 1)) / count }
}

/**
 * Input order determines placement; ties use the first logical column.
 *
 * @param {number[]} heights card heights in logical order
 * @param {number} columns column count
 * @param {number} gap space between cards
 */
export function packMasonry(heights, columns, gap) {
	const bottoms = Array(columns).fill(0)
	const positions = heights.map((height) => {
		const column = bottoms.indexOf(Math.min(...bottoms))
		const top = bottoms[column]
		bottoms[column] += height + gap
		return { column, top }
	})
	return { positions, height: Math.max(0, Math.max(...bottoms) - gap) }
}

/**
 * Match a stable drag-start rectangle, including half the gap around it.
 *
 * @param {object[]} rectangles initial card bounds
 * @param {number} x horizontal pointer offset
 * @param {number} y vertical pointer offset
 * @param {number} gap space between cards
 */
export function masonryDropTarget(rectangles, x, y, gap) {
	const inset = gap / 2
	const target = rectangles.find((rect) => x >= rect.left - inset && x <= rect.left + rect.width + inset
		&& y >= rect.top - inset && y <= rect.top + rect.height + inset)
	return target ? { id: target.id, after: y > target.top + target.height / 2 } : null
}

function layoutBoard(grid) {
	const width = grid.getBoundingClientRect().width
	if (!width) {
		return
	}
	const style = getComputedStyle(grid)
	const gap = parseFloat(style.columnGap) || 0
	const minWidth = parseFloat(style.getPropertyValue('--board-min-card-width')) || 240
	const columns = masonryColumns(width, minWidth, gap)
	const items = [...grid.children]
		.sort((a, b) => Number(a.style.order) - Number(b.style.order))

	grid.style.setProperty('--board-card-width', columns.width + 'px')
	grid.dataset.masonry = ''

	// Read all heights after setting the common width, then write positions together.
	const layout = packMasonry(items.map((item) => item.getBoundingClientRect().height), columns.count, gap)
	items.forEach((item, index) => {
		const { column, top } = layout.positions[index]
		item.style.setProperty('--board-start', column * (columns.width + gap) + 'px')
		item.style.setProperty('--board-top', top + 'px')
	})
	grid.style.setProperty('--board-height', layout.height + 'px')
}

const layouts = new WeakMap()

/** Keep the same card elements mounted while widths, content and drag order change. */
export const masonryLayout = {
	mounted(grid) {
		let frame = null
		let destroyed = false
		const schedule = () => {
			if (!destroyed && frame === null) {
				frame = requestAnimationFrame(() => {
					frame = null
					layoutBoard(grid)
				})
			}
		}
		const observer = new ResizeObserver(schedule)
		let observed = new Set()
		observer.observe(grid)
		const update = () => {
			const items = new Set(grid.children)
			for (const item of observed) {
				if (!items.has(item)) {
					observer.unobserve(item)
				}
			}
			for (const item of items) {
				if (!observed.has(item)) {
					observer.observe(item)
				}
			}
			observed = items
			schedule()
		}
		layouts.set(grid, {
			update,
			destroy() {
				destroyed = true
				observer.disconnect()
				if (frame !== null) {
					cancelAnimationFrame(frame)
				}
			},
		})
		update()
	},
	updated(grid) {
		layouts.get(grid)?.update()
	},
	beforeUnmount(grid) {
		layouts.get(grid)?.destroy()
		layouts.delete(grid)
	},
}

const sentinels = new WeakMap()

/** The sentinel is keyed by the visible count, so it re-arms after every batch. */
export const loadNextBatch = {
	mounted(element, binding) {
		let active = true
		const observer = new IntersectionObserver((entries) => {
			if (active && entries.some((entry) => entry.isIntersecting)) {
				active = false
				observer.disconnect()
				binding.value()
			}
		}, { root: element.closest('.notes-board'), rootMargin: '0px 0px 320px 0px' })
		sentinels.set(element, () => {
			active = false
			observer.disconnect()
		})
		observer.observe(element)
	},
	beforeUnmount(element) {
		sentinels.get(element)?.()
		sentinels.delete(element)
	},
}
