/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import { login } from '../support/login.ts'
import { uniqueTitle } from '../support/note.ts'

// The test server shares one user preference across browser contexts.
test.describe.configure({ mode: 'serial' })

async function setBoardEnabled(page: Page, enabled: boolean) {
	await page.goto('/index.php/apps/notes/')
	await page.getByText('Notes settings', { exact: true }).first().click()
	await page.getByText('Experimental features', { exact: true }).first().click()
	const setting = page.getByRole('checkbox', { name: 'Experimental \'Keep\' View' })
	await expect(setting).toBeVisible()
	if (enabled !== await setting.isChecked()) {
		await setting.setChecked(enabled)
	}
	await expect(setting).toHaveJSProperty('checked', enabled)
	await page.keyboard.press('Escape')
	if (enabled) {
		await page.goto('/index.php/apps/notes/board')
		await expect(page.getByRole('heading', { name: /Note board/ })).toBeVisible()
	} else {
		await page.goto('/index.php/apps/notes/board')
		await expect(page).not.toHaveURL(/\/board$/)
		await expect(page.getByText('Board view', { exact: true })).toHaveCount(0)
	}
}

test('board opt-in setting hides and restores the original view', async ({ page }) => {
	await login(page)
	await setBoardEnabled(page, false)
	await setBoardEnabled(page, true)
	await page.reload()
	await expect(page.getByRole('heading', { name: /Note board.*Experimental/ })).toBeVisible()
	await setBoardEnabled(page, false)
})

test('Notes dark mode persists through reload and themes the board', async ({ page }) => {
	await login(page)
	await setBoardEnabled(page, true)
	const root = page.locator('#content-vue')
	try {
		await page.getByText('Notes settings', { exact: true }).first().click()
		await page.getByText('Experimental features', { exact: true }).first().click()
		const setting = page.getByRole('checkbox', { name: 'Enable dark mode for Notes' })
		await setting.setChecked(true)
		await expect(root).toHaveClass(/notes-dark/)
		await expect(root).toHaveCSS('color-scheme', 'dark')
		await page.keyboard.press('Escape')
		await page.reload()
		await expect(root).toHaveClass(/notes-dark/)
	} finally {
		await page.getByText('Notes settings', { exact: true }).first().click()
		await page.getByText('Experimental features', { exact: true }).first().click()
		await page.getByRole('checkbox', { name: 'Enable dark mode for Notes' }).setChecked(false)
		await expect(root).not.toHaveClass(/notes-dark/)
		await page.keyboard.press('Escape')
		await setBoardEnabled(page, false)
	}
})

test('board preserves favorites, checkboxes and the note route', async ({ page, request }, testInfo) => {
	const title = uniqueTitle('board', testInfo)
	const headers = { Authorization: 'Basic ' + Buffer.from(`${process.env.NC_USER ?? 'admin'}:${process.env.NC_PASS ?? 'admin'}`).toString('base64') }
	const content = '- [ ] Milk\n- [x] Eggs\n' + Array.from({ length: 10 }, (_, i) => ('Long line ' + i + ' ').repeat(40)).join('\n')
	const created = await request.post('/index.php/apps/notes/api/v1/notes', { headers, data: { title, content } })
	expect(created.ok()).toBeTruthy()
	const note = await created.json()
	const path = `/index.php/apps/notes/api/v1/notes/${note.id}`
	try {
		await login(page)
		await setBoardEnabled(page, true)
		await page.getByRole('textbox', { name: 'Search for notes' }).fill(title)
		const card = page.locator('.board-card').filter({ hasText: title })
		await expect(card.getByRole('link', { name: title })).toBeVisible()
		await card.getByRole('checkbox', { name: 'Milk' }).check()
		await expect(page).toHaveURL(/\/board$/)
		await expect.poll(async () => (await (await request.get(path, { headers })).json()).content).toContain('- [x] Milk')
		await card.getByRole('button', { name: 'Add to favorites' }).click()
		await expect.poll(async () => (await (await request.get(path, { headers })).json()).favorite).toBe(true)
		await page.reload()
		await page.getByRole('textbox', { name: 'Search for notes' }).fill(title)
		await expect(card.getByRole('button', { name: 'Remove from favorites' })).toBeVisible()
		await expect(card.getByRole('checkbox', { name: 'Milk' })).toBeChecked()
		const preview = card.locator('.board-card__preview')
		await expect(preview).toHaveCSS('overflow-y', 'hidden')
		await expect.poll(() => preview.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
		await expect(card.locator('.board-card__ellipsis')).toHaveText('...')
		await preview.getByText('Long line 0', { exact: false }).click({ position: { x: 10, y: 8 } })
		await expect(page).toHaveURL(new RegExp('/board/note/' + note.id + '$'))
		await expect(page.locator('.note-container--focused')).toBeVisible()
		await expect(page.locator('.content-list')).toHaveCount(0)
		await expect(page.locator('.board-note-dialog')).toBeVisible()
		await expect(page.locator('.board-note-dialog .CodeMirror')).toBeVisible()
		await expect(page.locator('.board-note-dialog .note-preview')).toHaveCount(0)
		await expect(page.locator('.notes-board')).toHaveAttribute('inert', '')
		const colorButton = page.getByRole('button', { name: 'Color', exact: true })
		await colorButton.click()
		const palette = page.getByRole('dialog', { name: 'Color', exact: true })
		await expect(palette.getByRole('button')).toHaveCount(7)
		await palette.getByRole('button', { name: 'Teal', exact: true }).click()
		await expect(palette).not.toBeVisible()
		await expect.poll(async () => (await (await request.get(path, { headers })).json()).content).toContain('color=aqua')
		await page.reload()
		await expect(page.locator('.note-container--focused')).toBeVisible()
		await expect(page.locator('.board-note-dialog .CodeMirror')).toBeVisible()
		await page.keyboard.press('Escape')
		await expect(page).toHaveURL(/\/board$/)
		await expect(page.getByRole('heading', { name: /Note board/ })).toBeVisible()
		await page.getByRole('textbox', { name: 'Search for notes' }).fill(title)
		await card.getByRole('link', { name: title }).click()
		await expect(page).toHaveURL(new RegExp('/board/note/' + note.id + '$'))
	} finally {
		await request.delete(path, { headers })
		await setBoardEnabled(page, false)
	}
})

test('board colors and manual order survive reload in Markdown without changing text or modification time', async ({ page, request }, testInfo) => {
	const prefix = uniqueTitle('board-order', testInfo)
	const headers = { Authorization: 'Basic ' + Buffer.from(`${process.env.NC_USER ?? 'admin'}:${process.env.NC_PASS ?? 'admin'}`).toString('base64') }
	const ids: number[] = []
	try {
		for (const suffix of ['A', 'B']) {
			const created = await request.post('/index.php/apps/notes/api/v1/notes', { headers, data: { title: prefix + suffix, content: 'Test' } })
			expect(created.ok()).toBeTruthy()
			ids.push((await created.json()).id)
		}
		await login(page)
		await setBoardEnabled(page, true)
		await page.getByRole('textbox', { name: 'Search for notes' }).fill(prefix)
		await expect(page.getByRole('combobox', { name: 'Sort by' })).toHaveCount(0)
		const titles = page.locator('.board-card__title')
		await expect(titles).toHaveCount(2)
		const dateOrder = await titles.allTextContents()
		const first = dateOrder[0].trim()
		const second = dateOrder[1].trim()
		const readNote = async (id: number) => (await (await request.get('/index.php/apps/notes/api/v1/notes/' + id, { headers })).json())
		const before = await Promise.all(ids.map(readNote))
		const colorButton = page.getByRole('button', { name: 'Color for ' + first, exact: true })
		const palette = page.getByRole('dialog', { name: 'Color for ' + first, exact: true })
		await colorButton.click()
		await expect(palette.getByRole('button', { name: 'Default', exact: true })).toHaveAttribute('aria-pressed', 'true')
		await palette.getByRole('button', { name: 'Blue', exact: true }).click()
		await expect(palette).not.toBeVisible()
		const item = page.locator('.notes-board__item').filter({ has: page.getByRole('link', { name: second, exact: true }) })
		const target = page.locator('.notes-board__item').filter({ has: page.getByRole('link', { name: first, exact: true }) })
		await expect(item.locator('.notes-board__handle')).toBeVisible()
		await expect(item.getByRole('button', { name: 'Move ' + second + ' earlier' })).toHaveCount(0)
		await expect(item.getByRole('button', { name: 'Move ' + second + ' later' })).toHaveCount(0)
		// Native selection inside the card may not reorder it or open the editor.
		const text = item.locator('.board-card__preview-content p').first()
		const bounds = (await text.boundingBox())!
		await page.mouse.move(bounds.x + 1, bounds.y + bounds.height / 2)
		await page.mouse.down()
		await page.mouse.move(bounds.x + 26, bounds.y + bounds.height / 2, { steps: 10 })
		await page.mouse.up()
		await expect.poll(() => page.evaluate(() => window.getSelection()?.toString().length ?? 0)).toBeGreaterThan(0)
		await expect(titles).toHaveText([first, second])
		await expect(page.locator('.board-note-dialog')).toHaveCount(0)
		await page.evaluate(() => window.getSelection()?.removeAllRanges())
		// The card's empty top-left padding is a native drag surface.
		await item.locator('.board-card').dragTo(target, { sourcePosition: { x: 5, y: 5 }, targetPosition: { x: 10, y: 5 } })
		await expect(titles).toHaveText([second, first])
		await page.reload()
		await page.getByRole('textbox', { name: 'Search for notes' }).fill(prefix)
		await expect(titles).toHaveText([second, first])
		await colorButton.click()
		await expect(palette.getByRole('button', { name: 'Blue', exact: true })).toHaveAttribute('aria-pressed', 'true')
		await page.keyboard.press('Escape')
		await expect(palette).not.toBeVisible()
		await page.getByRole('button', { name: 'Reset position of ' + second }).click()
		await expect(titles).toHaveText([first, second])
		const after = await Promise.all(ids.map(readNote))
		expect(after.map((note) => note.modified)).toEqual(before.map((note) => note.modified))
		for (const note of after) {
			expect(note.content).toMatch(/^<!-- ncnotes:metadata v1\n/)
			expect(note.content.split('-->\n\n')[1]).toBe('Test')
		}
		expect(after.some((note) => note.content.includes('color=sky'))).toBe(true)
		expect(after.some((note) => /order-other=auto@/.test(note.content))).toBe(true)
		await colorButton.click()
		await palette.getByRole('button', { name: 'Default', exact: true }).click()
		await expect(palette).not.toBeVisible()
	} finally {
		for (const id of ids) {
			await request.delete('/index.php/apps/notes/api/v1/notes/' + id, { headers })
		}
		await setBoardEnabled(page, false)
	}
})

test('board packs unequal height notes in logical order at desktop and mobile widths', async ({ page, request }, testInfo) => {
	const prefix = uniqueTitle('board-grid', testInfo)
	const headers = { Authorization: 'Basic ' + Buffer.from(`${process.env.NC_USER ?? 'admin'}:${process.env.NC_PASS ?? 'admin'}`).toString('base64') }
	const ids: number[] = []
	try {
		for (let i = 0; i < 7; i++) {
			const created = await request.post('/index.php/apps/notes/api/v1/notes', { headers, data: { title: prefix + i, content: Array.from({ length: 1 + (i % 4) * 3 }, (_, line) => 'Test ' + i + ': line ' + line).join('\n') } })
			expect(created.ok()).toBeTruthy()
			ids.push((await created.json()).id)
		}
		await login(page)
		await setBoardEnabled(page, true)
		await page.getByRole('textbox', { name: 'Search for notes' }).fill(prefix)
		const items = page.locator('.notes-board__item')
		await expect(items).toHaveCount(7)
		for (const width of [1440, 390]) {
			await page.setViewportSize({ width, height: 900 })
			await expect.poll(async () => items.evaluateAll((elements) => {
				const positions = elements.map((el, index) => {
					const rect = el.getBoundingClientRect()
					return { index, x: rect.x, y: rect.y, bottom: rect.bottom, width: rect.width }
				})
				const visual = positions.slice().sort((a, b) => a.y - b.y || a.x - b.x)
				if (visual.some((p, index) => p.index !== index)) {
					return false
				}
				for (const position of positions) {
					const previous = positions.filter((p) => Math.abs(p.x - position.x) < 1 && p.index < position.index).at(-1)
					if (previous && Math.abs(position.y - previous.bottom - 12) > 1) {
						return false
					}
				}
				const grid = elements[0].parentElement!.getBoundingClientRect()
				return positions.every((p) => p.x >= grid.x - 1 && p.x + p.width <= grid.right + 1 && p.bottom <= grid.bottom + 1)
			})).toBe(true)
		}
	} finally {
		await page.setViewportSize({ width: 1440, height: 900 })
		for (const id of ids) {
			await request.delete('/index.php/apps/notes/api/v1/notes/' + id, { headers })
		}
		await setBoardEnabled(page, false)
	}
})

test('board mounts the next batches of notes on scroll without a Show more button', async ({ page, request }, testInfo) => {
	const prefix = uniqueTitle('board-scroll', testInfo)
	const headers = { Authorization: 'Basic ' + Buffer.from(`${process.env.NC_USER ?? 'admin'}:${process.env.NC_PASS ?? 'admin'}`).toString('base64') }
	const ids: number[] = []
	try {
		for (let i = 0; i < 50; i++) {
			const created = await request.post('/index.php/apps/notes/api/v1/notes', { headers, data: { title: prefix + i, content: 'Test note ' + i } })
			expect(created.ok()).toBeTruthy()
			ids.push((await created.json()).id)
		}
		await login(page)
		await setBoardEnabled(page, true)
		await page.setViewportSize({ width: 390, height: 700 })
		await page.getByRole('textbox', { name: 'Search for notes' }).fill(prefix)
		const items = page.locator('.notes-board__item')
		await expect(items).toHaveCount(24)
		await expect(page.getByRole('button', { name: 'Show more' })).toHaveCount(0)
		const board = page.locator('.notes-board')
		await board.evaluate((element) => {
			element.scrollTop = element.scrollHeight
		})
		await expect(items).toHaveCount(48)
		await board.evaluate((element) => {
			element.scrollTop = element.scrollHeight
		})
		await expect(items).toHaveCount(50)
		await expect(page.locator('.notes-board__sentinel')).toHaveCount(0)
	} finally {
		await page.setViewportSize({ width: 1440, height: 900 })
		for (const id of ids) {
			await request.delete('/index.php/apps/notes/api/v1/notes/' + id, { headers })
		}
		await setBoardEnabled(page, false)
	}
})

test('board category and color changes work in cards, the editor dialog and multi-selection', async ({ page, request }, testInfo) => {
	const prefix = uniqueTitle('board-category', testInfo)
	const target = prefix + '-category'
	const headers = { Authorization: 'Basic ' + Buffer.from(`${process.env.NC_USER ?? 'admin'}:${process.env.NC_PASS ?? 'admin'}`).toString('base64') }
	const ids: number[] = []
	const path = '/index.php/apps/notes/api/v1/notes'
	const readNote = async (id: number) => (await (await request.get(path + '/' + id, { headers })).json())
	try {
		for (const suffix of ['A', 'B']) {
			const created = await request.post(path, { headers, data: { title: prefix + suffix, content: 'Category move test' } })
			expect(created.ok()).toBeTruthy()
			ids.push((await created.json()).id)
		}
		await login(page)
		await setBoardEnabled(page, true)
		const search = page.getByRole('textbox', { name: 'Search for notes' })
		await search.fill(prefix)
		const card = page.locator('.board-card').filter({ has: page.getByRole('link', { name: prefix + 'A', exact: true }) })
		await card.getByRole('button', { name: 'Change category of ' + prefix + 'A', exact: true }).click()
		const picker = page.locator('.board-category-picker:visible')
		await picker.getByRole('textbox').fill(target)
		await picker.getByRole('button', { name: 'Create category and move' }).click()
		await expect.poll(async () => (await readNote(ids[0])).category).toBe(target)
		await card.locator('.board-card__body').click()
		const dialog = page.locator('.board-note-dialog')
		await expect(dialog).toBeVisible()
		await expect(page.locator('.notes-board')).toHaveAttribute('inert', '')
		await dialog.getByRole('button', { name: 'Change category', exact: true }).click()
		await picker.getByRole('button', { name: 'Uncategorized', exact: true }).click()
		await expect.poll(async () => (await readNote(ids[0])).category).toBe('')
		await expect(dialog).toBeVisible()
		await dialog.locator('.modal-container__close').click()
		await expect(page).toHaveURL(/\/board$/)
		await expect(search).toHaveValue(prefix)
		await card.getByRole('button', { name: 'Color for ' + prefix + 'A', exact: true }).click()
		await page.getByRole('dialog', { name: 'Color for ' + prefix + 'A', exact: true }).getByRole('button', { name: 'Blue', exact: true }).click()
		await expect.poll(async () => (await readNote(ids[0])).content).toContain('color=sky')
		await page.getByRole('button', { name: 'Select notes', exact: true }).click()
		await page.getByRole('checkbox', { name: 'Select ' + prefix + 'A', exact: true }).check()
		await page.getByRole('checkbox', { name: 'Select ' + prefix + 'B', exact: true }).check()
		const bulkColor = page.getByRole('button', { name: 'Color for selected notes', exact: true })
		const bulkPalette = page.getByRole('dialog', { name: 'Color for selected notes', exact: true })
		await bulkColor.click()
		await expect(bulkPalette.locator('button[aria-pressed="true"]')).toHaveCount(0)
		await bulkPalette.getByRole('button', { name: 'Green', exact: true }).click()
		await expect.poll(async () => (await Promise.all(ids.map(readNote))).every((note) => note.content.includes('color=sage'))).toBe(true)
		await expect(page.getByRole('checkbox', { name: 'Select ' + prefix + 'A', exact: true })).toBeChecked()
		await expect(page.getByRole('checkbox', { name: 'Select ' + prefix + 'B', exact: true })).toBeChecked()
		await bulkColor.click()
		await expect(bulkPalette.getByRole('button', { name: 'Green', exact: true })).toHaveAttribute('aria-pressed', 'true')
		await bulkPalette.getByRole('button', { name: 'Default', exact: true }).click()
		await expect.poll(async () => (await Promise.all(ids.map(readNote))).every((note) => note.content.includes('color=default'))).toBe(true)
		await page.getByRole('button', { name: 'Change category of selected notes', exact: true }).click()
		await picker.getByRole('textbox').fill(target)
		const existing = picker.getByRole('button', { name: target, exact: true })
		if (await existing.count()) {
			await existing.click()
		} else {
			await picker.getByRole('button', { name: 'Create category and move' }).click()
		}
		await expect.poll(async () => (await Promise.all(ids.map(readNote))).map((note) => note.category)).toEqual([target, target])
		await expect(page.getByRole('button', { name: 'Select notes', exact: true })).toBeVisible()
		for (const note of await Promise.all(ids.map(readNote))) {
			expect(note.content.split('-->\n\n').at(-1)).toBe('Category move test')
		}
	} finally {
		for (const id of ids) {
			await request.delete(path + '/' + id, { headers })
		}
		await setBoardEnabled(page, false)
	}
})

test('board opens directly in edit mode, saves only actual changes and discards undone drafts', async ({ page, request }, testInfo) => {
	const title = uniqueTitle('board-direct-edit', testInfo)
	const headers = { Authorization: 'Basic ' + Buffer.from(`${process.env.NC_USER ?? 'admin'}:${process.env.NC_PASS ?? 'admin'}`).toString('base64') }
	const original = 'Original note body'
	const creation = '2018-07-17T12:00:00.000Z'
	const content = '<!-- ncnotes:metadata v1\ncreated-at=' + creation + '\n-->\n\n' + original
	const created = await request.post('/index.php/apps/notes/api/v1/notes', { headers, data: { title, content } })
	expect(created.ok()).toBeTruthy()
	const note = await created.json()
	const path = `/index.php/apps/notes/api/v1/notes/${note.id}`
	const readNote = async () => (await (await request.get(path, { headers })).json())
	const dialog = page.locator('.board-note-dialog')
	const editor = dialog.locator('.CodeMirror')
	const undo = dialog.getByRole('button', { name: 'Undo unsaved changes' })
	const titleField = dialog.locator('.board-note-title input')
	const open = async () => {
		await page.getByRole('link', { name: title, exact: true }).click()
		await expect(editor).toBeVisible()
		await expect(dialog.locator('.note-preview')).toHaveCount(0)
		await expect(undo).toBeDisabled()
		await expect(titleField).toHaveValue(title)
		const date = dialog.locator('.board-note-created time')
		await expect(date).toHaveAttribute('datetime', creation)
		await expect(date).toHaveText(/^Created on /)
	}
	const close = async () => {
		await dialog.locator('.modal-container__close').click()
		await expect(page).toHaveURL(/\/board$/)
	}
	const setText = async (text: string) => {
		await editor.evaluate((element, value) => {
			(element as HTMLElement & { CodeMirror: { setValue: (value: string) => void } }).CodeMirror.setValue(value)
		}, text)
		await expect(undo).toBeEnabled()
	}
	try {
		await login(page)
		await setBoardEnabled(page, true)
		await page.getByRole('textbox', { name: 'Search for notes' }).fill(title)
		const before = await readNote()
		const cardDate = page.locator('.board-card').filter({ hasText: title }).locator('time')
		await expect(cardDate).toHaveAttribute('datetime', creation)
		const dateLabel = (await cardDate.textContent())?.trim()
		await open()
		await expect(dialog.locator('.board-note-created time')).toHaveText(dateLabel!)
		await close()
		expect((await readNote()).etag).toBe(before.etag)
		await open()
		await setText('Discard this draft')
		await titleField.fill('Discard this title')
		await undo.click()
		await expect(undo).toBeDisabled()
		await expect(editor.locator('.CodeMirror-code')).toHaveText(original)
		await expect(titleField).toHaveValue(title)
		await close()
		expect((await readNote()).etag).toBe(before.etag)
		await open()
		await setText('Saved body')
		const renamed = title + '-renamed'
		await titleField.fill(renamed)
		expect((await readNote()).title).toBe(title)
		await close()
		await expect.poll(async () => (await readNote()).content.split('-->\n\n').at(-1)).toBe('Saved body')
		await expect.poll(async () => (await readNote()).title).toBe(renamed)
		await expect(page.getByRole('link', { name: renamed, exact: true })).toBeVisible()
		await page.getByRole('link', { name: renamed, exact: true }).click()
		await expect(titleField).toHaveValue(renamed)
		await expect(dialog.locator('.board-note-created time')).toHaveAttribute('datetime', creation)
		await close()
	} finally {
		await request.delete(path, { headers })
		await setBoardEnabled(page, false)
	}
})

test('can cancel a new board note without creating any file', async ({ page, request }, testInfo) => {
	const title = uniqueTitle('board-cancel-create', testInfo)
	const headers = { Authorization: 'Basic ' + Buffer.from(`${process.env.NC_USER ?? 'admin'}:${process.env.NC_PASS ?? 'admin'}`).toString('base64') }
	const path = '/index.php/apps/notes/api/v1/notes'
	await login(page)
	await setBoardEnabled(page, true)
	try {
		const composer = page.locator('.notes-board__composer')
		await page.getByRole('button', { name: 'New note', exact: true }).click()
		await composer.getByRole('textbox', { name: 'Title' }).fill(title)
		await composer.getByRole('textbox', { name: 'Note content' }).fill('Discard this content')
		await composer.getByRole('button', { name: 'Cancel', exact: true }).click()
		await expect(composer).toHaveCount(0)
		await page.getByRole('button', { name: 'New note', exact: true }).click()
		await expect(composer.getByRole('textbox', { name: 'Title' })).toHaveValue('')
		await expect(composer.getByRole('textbox', { name: 'Note content' })).toHaveValue('')
		await composer.getByRole('button', { name: 'Cancel', exact: true }).click()
		const notes = await (await request.get(path, { headers })).json()
		expect(notes.some((note: { title: string }) => note.title === title)).toBe(false)
	} finally {
		await setBoardEnabled(page, false)
	}
})

test('dashboard note link opens the configured view and sharing stays inside the popup', async ({ page, request }, testInfo) => {
	const title = uniqueTitle('board-dashboard-share', testInfo)
	const headers = { Authorization: 'Basic ' + Buffer.from(`${process.env.NC_USER ?? 'admin'}:${process.env.NC_PASS ?? 'admin'}`).toString('base64') }
	const path = '/index.php/apps/notes/api/v1/notes'
	const created = await request.post(path, { headers, data: { title, content: 'Shared body' } })
	expect(created.ok()).toBeTruthy()
	const id = (await created.json()).id
	const link = '/index.php/apps/notes/open/' + id
	try {
		await login(page)
		await setBoardEnabled(page, true)
		await page.goto(link)
		await expect(page).toHaveURL(new RegExp('/board/note/' + id + '$'))
		const dialog = page.locator('.board-note-dialog')
		const editor = dialog.locator('.CodeMirror')
		await expect(editor).toBeVisible()
		await editor.evaluate((element) => {
			(element as HTMLElement & { CodeMirror: { setValue: (value: string) => void } }).CodeMirror.setValue('Unsaved share draft')
		})
		await dialog.getByRole('button', { name: 'Share', exact: true }).click()
		const sidebar = dialog.locator('[data-cy-notes-sidebar]')
		await expect(sidebar).toBeVisible()
		await expect(page.getByText('Internal shares')).toBeVisible({ timeout: 15000 })
		await expect(page.locator('[data-cy-notes-sidebar]')).toHaveCount(1)
		await expect(page).toHaveURL(new RegExp('/board/note/' + id + '$'))
		await sidebar.getByRole('button', { name: 'Close sidebar' }).click()
		await expect(editor).toBeVisible()
		await expect(editor.locator('.CodeMirror-code')).toHaveText('Unsaved share draft')
		await dialog.getByRole('button', { name: 'Undo unsaved changes' }).click()
		await dialog.locator('.modal-container__close').click()
		await expect(page).toHaveURL(/\/board$/)
		await setBoardEnabled(page, false)
		await page.goto(link)
		await expect(page).toHaveURL(new RegExp('/note/' + id + '$'))
		await expect(page.locator('.content-list')).toBeVisible()
		await expect(page.locator('.board-note-dialog')).toHaveCount(0)
	} finally {
		await request.delete(path + '/' + id, { headers })
		await setBoardEnabled(page, false)
	}
})

test('deletes from a card or from the popup and preserves undo in the board view', async ({ page, request }, testInfo) => {
	const title = uniqueTitle('board-delete', testInfo)
	const headers = { Authorization: 'Basic ' + Buffer.from(`${process.env.NC_USER ?? 'admin'}:${process.env.NC_PASS ?? 'admin'}`).toString('base64') }
	const path = '/index.php/apps/notes/api/v1/notes'
	const created = await request.post(path, { headers, data: { title, content: 'Original Markdown' } })
	expect(created.ok()).toBeTruthy()
	try {
		await login(page)
		await setBoardEnabled(page, true)
		await page.getByRole('textbox', { name: 'Search for notes' }).fill(title)
		const card = page.locator('.board-card').filter({ has: page.getByRole('link', { name: title, exact: true }) })
		const confirmation = page.getByRole('dialog', { name: 'Delete note', exact: true })
		const deleteCard = card.getByRole('button', { name: 'Delete note ' + title, exact: true })
		await deleteCard.click()
		await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click()
		await expect(card).toBeVisible()
		await deleteCard.click()
		await confirmation.getByRole('button', { name: 'Delete', exact: true }).click()
		await expect(card).toHaveCount(0)
		await expect(page).toHaveURL(/\/board$/)
		await page.getByRole('button', { name: 'Undo Delete', exact: true }).click()
		await expect(card).toBeVisible()

		await card.getByRole('link', { name: title, exact: true }).click()
		const dialog = page.locator('.board-note-dialog')
		await expect(dialog.locator('.CodeMirror')).toBeVisible()
		await dialog.locator('.action-buttons .action-item__menutoggle').first().click()
		await page.getByRole('menuitem', { name: 'Delete note', exact: true }).click()
		await confirmation.getByRole('button', { name: 'Delete', exact: true }).click()
		await expect(page).toHaveURL(/\/board$/)
		await expect(dialog).toHaveCount(0)
		await expect(card).toHaveCount(0)
		await page.getByRole('button', { name: 'Undo Delete', exact: true }).click()
		await expect(card).toBeVisible()
	} finally {
		const notes = await (await request.get(path, { headers })).json()
		for (const note of notes.filter((note: { title: string }) => note.title === title)) {
			await request.delete(path + '/' + note.id, { headers })
		}
		await setBoardEnabled(page, false)
	}
})

test('read-only notes have preview only, no edit or deletion actions', async ({ page, request }, testInfo) => {
	const title = uniqueTitle('board-read-only', testInfo)
	const headers = { Authorization: 'Basic ' + Buffer.from(`${process.env.NC_USER ?? 'admin'}:${process.env.NC_PASS ?? 'admin'}`).toString('base64') }
	const path = '/index.php/apps/notes/api/v1/notes'
	const created = await request.post(path, { headers, data: { title, content: '- [ ] Read-only task' } })
	expect(created.ok()).toBeTruthy()
	const id = (await created.json()).id
	try {
		await login(page)
		await page.route('**/apps/notes/api/v1/notes?exclude=content', async (route) => {
			const response = await route.fetch()
			const notes = await response.json()
			await route.fulfill({ response, json: notes.map((note: { id: number }) => note.id === id ? { ...note, readonly: true, deletable: false } : note) })
		})
		await page.route(new RegExp('/index.php/apps/notes/notes/' + id + '(\\?.*)?$'), async (route) => {
			if (route.request().method() !== 'GET') {
				await route.continue()
				return
			}
			const response = await route.fetch()
			await route.fulfill({ response, json: { ...await response.json(), readonly: true, deletable: false } })
		})
		await setBoardEnabled(page, true)
		await page.getByRole('textbox', { name: 'Search for notes' }).fill(title)
		const card = page.locator('.board-card').filter({ has: page.getByRole('link', { name: title, exact: true }) })
		await expect(card.getByRole('checkbox', { name: 'Read-only task' })).toBeDisabled()
		await expect(card.getByRole('button', { name: 'Delete note ' + title, exact: true })).toHaveCount(0)
		await card.getByRole('link', { name: title, exact: true }).click()
		const dialog = page.locator('.board-note-dialog')
		await expect(dialog.locator('.note-preview')).toBeVisible()
		await expect(dialog.locator('.note-preview input[type="checkbox"]')).toBeDisabled()
		await expect(dialog.locator('.board-note-title input')).toBeDisabled()
		await dialog.locator('.action-buttons .action-item__menutoggle').first().click()
		await expect(page.getByRole('menuitem', { name: 'Edit', exact: true })).toHaveCount(0)
		await expect(page.getByRole('menuitem', { name: 'Delete note', exact: true })).toHaveCount(0)
		await page.keyboard.press('Escape')
		await page.keyboard.press('Control+/')
		await expect(dialog.locator('.CodeMirror')).toHaveCount(0)
		await expect(dialog.locator('.note-preview')).toBeVisible()
	} finally {
		await request.delete(path + '/' + id, { headers })
		await setBoardEnabled(page, false)
	}
})
