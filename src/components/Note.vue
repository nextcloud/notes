<!--
  - SPDX-FileCopyrightText: 2019 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->

<template>
	<NoteRich v-if="isRichMode" :noteId="noteId" />
	<NotePlain v-else-if="isPlainMode" :noteId="noteId" />
	<div v-else />
</template>

<script>
import NotePlain from './NotePlain.vue'
import NoteRich from './NoteRich.vue'
import { readDocument } from '../BoardMetadata.js'
import { fetchNote } from '../NotesService.js'
import store from '../store.js'

export default {
	name: 'Note',

	components: {
		NoteRich,
		NotePlain,
	},

	props: {
		noteId: {
			type: String,
			required: true,
		},
	},

	data() {
		return { resolvedId: null, managed: false }
	},

	computed: {
		isRichMode() {
			return this.resolvedId === this.noteId && !this.managed && OC.appswebroots?.text && store.app?.settings?.noteMode === 'rich'
		},

		isPlainMode() {
			return this.resolvedId === this.noteId && (this.managed || store.app?.settings?.noteMode === 'edit' || store.app?.settings?.noteMode === 'preview')
		},
	},

	watch: {
		noteId: {
			immediate: true,
			async handler(id) {
				this.resolvedId = null
				let note = store.notes.getNote(Number(id))
				if (typeof note?.content !== 'string') {
					try {
						note = await fetchNote(Number(id))
					} catch {
						note = null
					}
				}
				if (this.noteId !== id) {
					return
				}
				// The separate Text app can normalize away HTML comments; use the
				// Markdown editor for managed files and unsupported metadata headers.
				const doc = readDocument(note?.content, note)
				this.managed = !doc || doc.managed || doc.body !== note.content
				this.resolvedId = id
			},
		},
	},
}
</script>
