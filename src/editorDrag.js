/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Let the editor move text that is dragged with the mouse, also when it is
 * dropped beside the lines.
 *
 * CodeMirror only handles drops onto its lines. Firefox accepts the others as
 * well and changes the lines itself: the text is then missing in the document,
 * while a copy that does not belong to it stays visible.
 *
 * @param {object} cm CodeMirror instance
 * @param {Element} area element around the editor in which text can be dropped
 * @return {() => void} removes the listeners
 */
export function handleTextDrag(cm, area) {
	const scroller = cm.getScrollerElement()
	const controller = new AbortController()
	const { signal } = controller

	// CodeMirror takes the position in the text that is closest to the mouse
	const passOn = (type, { clientX, clientY, dataTransfer }) => {
		scroller.dispatchEvent(new DragEvent(type, { cancelable: true, clientX, clientY, dataTransfer }))
	}

	for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
		area.addEventListener(type, (event) => {
			if (cm.state.draggingText && !scroller.contains(event.target)) {
				event.preventDefault()
				passOn(type, event)
			}
		}, { signal })
	}

	// a drag that is cancelled or ends elsewhere sends no drop
	area.addEventListener('dragend', (event) => {
		passOn('dragleave', event)
		if (cm.state.draggingText) {
			cm.state.draggingText(event)
		}
	}, { signal })

	cm.getInputField().addEventListener('beforeinput', (event) => {
		if (event.inputType === 'deleteByDrag' || event.inputType === 'insertFromDrop') {
			event.preventDefault()
		}
	}, { signal })

	return () => controller.abort()
}
