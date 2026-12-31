/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Locator } from '@playwright/test'

import { expect } from '@playwright/test'

/**
 * Set a checkbox through its keyboard interaction, including controls whose
 * native input is covered by the styled label.
 * @param checkbox A locator for the checkbox
 * @param checked The desired state
 */
export async function setCheckbox(checkbox: Locator, checked = true): Promise<void> {
	await expect(checkbox).toBeVisible()
	await expect(checkbox).toBeEnabled()
	if (await checkbox.isChecked() !== checked) {
		await checkbox.press('Space')
	}
	await expect(checkbox).toBeChecked({ checked })
}
