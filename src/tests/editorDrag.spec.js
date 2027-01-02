/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import CodeMirror from 'codemirror'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleTextDrag } from '../editorDrag.js'

const TEXT = 'one\ntwo\nthree'

let area, cm, stop

/**
 * @param {string} type event type
 * @param {Element} target element the event is sent to
 * @param {object} props further properties of the event
 * @return {Event} the event after it was sent
 */
function send(type, target, props = {}) {
	const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), props)
	target.dispatchEvent(event)
	return event
}

/** Drag the word "two" the way CodeMirror marks it. */
function startDrag() {
	cm.setSelection({ line: 1, ch: 0 }, { line: 1, ch: 3 })
	const finish = vi.fn(() => {
		cm.state.draggingText = false
	})
	cm.state.draggingText = finish
	cm.getScrollerElement().addEventListener('drop', finish, { once: true })
	return finish
}

beforeAll(() => {
	// jsdom has no layout and no DragEvent; CodeMirror only needs these to exist
	window.DragEvent = class extends MouseEvent {
		constructor(type, init) {
			super(type, init)
			this.dataTransfer = init.dataTransfer
		}
	}
	document.createRange = () => ({
		setStart() {},
		setEnd() {},
		getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }),
		getClientRects: () => [],
	})
})

beforeEach(() => {
	area = document.body.appendChild(document.createElement('div'))
	cm = CodeMirror(area, { value: TEXT, inputStyle: 'contenteditable' })
	stop = handleTextDrag(cm, area)
})

afterEach(() => {
	stop()
	area.remove()
})

describe('handleTextDrag', () => {
	const dataTransfer = { files: [], getData: () => 'two' }

	// without a layout every position is the end of the first line
	const MOVED = 'onetwo\n\nthree'

	it('moves text dropped beside the lines and finishes the drag', () => {
		const finish = startDrag()
		expect(send('dragenter', area).defaultPrevented).toBe(true)
		expect(send('dragover', area).defaultPrevented).toBe(true)
		expect(send('drop', area, { dataTransfer }).defaultPrevented).toBe(true)
		expect(cm.getValue()).toBe(MOVED)
		expect(cm.getSelection()).toBe('two')
		expect(finish).toHaveBeenCalledTimes(1)
	})

	it('moves text dropped onto the lines only once', () => {
		startDrag()
		send('drop', cm.getInputField(), { dataTransfer })
		expect(cm.getValue().split('two')).toHaveLength(2)
		expect(cm.historySize().undo).toBe(1)
	})

	it('ignores what is dragged in from elsewhere', () => {
		expect(send('dragover', area).defaultPrevented).toBe(false)
		expect(send('drop', area, { dataTransfer }).defaultPrevented).toBe(false)
		expect(cm.getValue()).toBe(TEXT)
	})

	it.each(['deleteByDrag', 'insertFromDrop'])('keeps the browser from editing the lines itself (%s)', (inputType) => {
		expect(send('beforeinput', cm.getInputField(), { inputType }).defaultPrevented).toBe(true)
	})

	it('lets the browser handle other input', () => {
		expect(send('beforeinput', cm.getInputField(), { inputType: 'insertText' }).defaultPrevented).toBe(false)
	})

	it('cleans up after a cancelled drag', () => {
		const finish = startDrag()
		send('dragover', area)
		expect(cm.display.dragCursor).toBeTruthy()
		send('dragend', cm.getInputField())
		expect(finish).toHaveBeenCalledTimes(1)
		expect(cm.display.dragCursor).toBeNull()
	})

	it('stops listening', () => {
		stop()
		startDrag()
		send('drop', area, { dataTransfer })
		expect(cm.getValue()).toBe(TEXT)
	})
})
