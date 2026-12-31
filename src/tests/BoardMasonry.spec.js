/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadNextBatch, masonryColumns, masonryDropTarget, masonryLayout, packMasonry } from '../BoardMasonry.js'

afterEach(() => {
	vi.unstubAllGlobals()
	document.body.replaceChildren()
})

describe('board masonry', () => {
	it('calculates responsive columns, including a narrow single column', () => {
		expect(masonryColumns(240, 240, 12)).toEqual({ count: 1, width: 240 })
		expect(masonryColumns(239, 240, 12)).toEqual({ count: 1, width: 239 })
		expect(masonryColumns(750, 240, 12)).toEqual({ count: 3, width: 242 })
		expect(masonryColumns(491, 240, 12)).toEqual({ count: 1, width: 491 })
		expect(masonryColumns(492, 240, 12)).toEqual({ count: 2, width: 240 })
	})

	it('fills the shortest column without leaving holes or reordering the input', () => {
		expect(packMasonry([300, 100, 100, 100, 50], 2, 12)).toEqual({
			positions: [
				{ column: 0, top: 0 },
				{ column: 1, top: 0 },
				{ column: 1, top: 112 },
				{ column: 1, top: 224 },
				{ column: 0, top: 312 },
			],
			height: 362,
		})
		expect(packMasonry([50, 20, 32], 1, 12)).toEqual({
			positions: [{ column: 0, top: 0 }, { column: 0, top: 62 }, { column: 0, top: 94 }],
			height: 126,
		})
		expect(packMasonry([], 3, 12)).toEqual({ positions: [], height: 0 })
	})

	it('appends batches without moving existing cards when measurements are unchanged', () => {
		const first = [90, 400, 200, 80, 120, 45]
		expect(packMasonry([...first, 160, 20, 50], 3, 12).positions.slice(0, first.length))
			.toEqual(packMasonry(first, 3, 12).positions)
	})

	it('accepts vertical before and after placement, including the small spaces between cards', () => {
		const rects = [
			{ id: 1, left: 0, top: 0, width: 240, height: 300 },
			{ id: 2, left: 252, top: 0, width: 240, height: 100 },
			{ id: 3, left: 252, top: 112, width: 240, height: 100 },
		]
		expect(masonryDropTarget(rects, 260, 25, 12)).toEqual({ id: 2, after: false })
		expect(masonryDropTarget(rects, 260, 103, 12)).toEqual({ id: 2, after: true })
		expect(masonryDropTarget(rects, 260, 110, 12)).toEqual({ id: 3, after: false })
		expect(masonryDropTarget(rects, 260, 230, 12)).toBeNull()
	})

	it('reflows measured cards on resize, height change, reorder and append without remounting', () => {
		let callback
		const observe = vi.fn()
		const unobserve = vi.fn()
		const disconnect = vi.fn()
		vi.stubGlobal('ResizeObserver', class {
			constructor(fn) { callback = fn }
			observe = observe
			unobserve = unobserve
			disconnect = disconnect
		})
		let nextFrame = 0
		const frames = new Map()
		vi.stubGlobal('requestAnimationFrame', (fn) => {
			frames.set(++nextFrame, fn)
			return nextFrame
		})
		vi.stubGlobal('cancelAnimationFrame', (id) => frames.delete(id))
		const flush = () => {
			const pending = [...frames.values()]
			frames.clear()
			pending.forEach((fn) => fn())
		}
		const grid = document.createElement('div')
		grid.style.columnGap = '12px'
		grid.style.setProperty('--board-min-card-width', '240px')
		document.body.append(grid)
		let width = 492
		grid.getBoundingClientRect = () => ({ width })
		const heights = [300, 100, 100, 100]
		const items = heights.map((_, index) => {
			const item = document.createElement('div')
			item.style.order = index
			item.getBoundingClientRect = () => ({ height: heights[index] })
			grid.append(item)
			return item
		})
		const top = (item) => item.style.getPropertyValue('--board-top')
		const start = (item) => item.style.getPropertyValue('--board-start')
		masonryLayout.mounted(grid)
		flush()
		expect(items.map(top)).toEqual(['0px', '0px', '112px', '224px'])
		expect(items.map(start)).toEqual(['0px', '252px', '252px', '252px'])
		expect(grid.style.getPropertyValue('--board-height')).toBe('324px')
		heights[0] = 50
		callback()
		flush()
		expect(items.map(top)).toEqual(['0px', '0px', '62px', '112px'])
		items[3].style.order = -1
		masonryLayout.updated(grid)
		flush()
		expect(top(items[3])).toBe('0px')
		expect(start(items[3])).toBe('0px')
		expect([...grid.children]).toEqual(items)
		width = 300
		callback()
		flush()
		expect(items.map(start)).toEqual(['0px', '0px', '0px', '0px'])
		expect(top(items[0])).toBe('112px')
		const added = document.createElement('div')
		added.style.order = '4'
		added.getBoundingClientRect = () => ({ height: 20 })
		grid.append(added)
		masonryLayout.updated(grid)
		flush()
		expect(observe).toHaveBeenCalledWith(added)
		expect(top(added)).toBe('398px')
		added.remove()
		masonryLayout.updated(grid)
		expect(unobserve).toHaveBeenCalledWith(added)
		masonryLayout.beforeUnmount(grid)
		expect(disconnect).toHaveBeenCalledOnce()
		callback()
		expect(frames.size).toBe(0)
	})
})

describe('board batch sentinel', () => {
	it('loads once near the scroll boundary, re-arms on a new element and ignores stale callbacks', () => {
		const callbacks = []
		const observers = []
		vi.stubGlobal('IntersectionObserver', class {
			constructor(fn, options) {
				callbacks.push(fn)
				observers.push({ options, instance: this })
			}

			observe = vi.fn()
			disconnect = vi.fn()
		})
		const board = document.createElement('section')
		board.className = 'notes-board'
		document.body.append(board)
		const first = document.createElement('div')
		board.append(first)
		const load = vi.fn()
		loadNextBatch.mounted(first, { value: load })
		expect(observers[0].options.root).toBe(board)
		callbacks[0]([{ isIntersecting: false }])
		expect(load).not.toHaveBeenCalled()
		callbacks[0]([{ isIntersecting: true }])
		callbacks[0]([{ isIntersecting: true }])
		expect(load).toHaveBeenCalledOnce()
		loadNextBatch.beforeUnmount(first)
		const second = document.createElement('div')
		board.replaceChildren(second)
		loadNextBatch.mounted(second, { value: load })
		callbacks[1]([{ isIntersecting: true }])
		expect(load).toHaveBeenCalledTimes(2)
		const third = document.createElement('div')
		board.replaceChildren(third)
		loadNextBatch.mounted(third, { value: load })
		loadNextBatch.beforeUnmount(third)
		callbacks[2]([{ isIntersecting: true }])
		expect(load).toHaveBeenCalledTimes(2)
		expect(observers.every(({ instance }) => instance.disconnect.mock.calls.length)).toBe(true)
	})
})
