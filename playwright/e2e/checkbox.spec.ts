/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { expect, test } from '@playwright/test'
import { setCheckbox } from '../support/checkbox.ts'

test('checkbox helper sets native and visually covered controls by keyboard', async ({ page }) => {
	await page.setContent(`
		<label><input type="checkbox"> Native</label>
		<label style="position: relative; display: inline-block; padding: 8px">
			<input type="checkbox" style="position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0">
			<span style="position: relative; display: block; padding: 8px; background: white"> Styled</span>
		</label>
	`)
	for (const name of ['Native', 'Styled']) {
		const checkbox = page.getByRole('checkbox', { name })
		await setCheckbox(checkbox)
		await expect(checkbox).toBeChecked()
		await setCheckbox(checkbox)
		await expect(checkbox).toBeChecked()
		await setCheckbox(checkbox, false)
		await expect(checkbox).not.toBeChecked()
	}
})
