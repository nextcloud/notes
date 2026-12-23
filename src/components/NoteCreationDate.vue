<!--
  - SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<time v-if="creationDate" :datetime="creationDate.toISOString()">
		{{ t('notes', 'Created on {date}', { date: creationLabel }) }}
	</time>
	<span v-else>{{ t('notes', 'Unknown creation date') }}</span>
</template>

<script>
import { creationTime } from '../BoardMetadata.js'

export default {
	name: 'NoteCreationDate',

	props: {
		note: { type: Object, required: true },
	},

	computed: {
		creationDate() {
			const timestamp = creationTime(this.note)
			return timestamp === null ? null : new Date(timestamp)
		},

		creationLabel() {
			return this.creationDate ? new Intl.DateTimeFormat(OC.getLanguage(), { dateStyle: 'medium' }).format(this.creationDate) : ''
		},
	},
}
</script>
