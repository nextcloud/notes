<!--
  - SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcModal class="board-note-dialog"
		:show="true"
		:name="title"
		:size="expanded ? 'full' : 'large'"
		:noClose="fileSaving"
		closeOnClickOutside
		disableSwipe
		@update:show="onShowChange"
	>
		<NotePlain :key="noteId"
			ref="noteEditor"
			:noteId="noteId"
			inDialog
			:expanded="expanded"
			@toggleFullscreen="expanded = !expanded"
			@categorySaving="categorySaving = $event"
			@titleSaving="titleSaving = $event"
		/>
	</NcModal>
</template>

<script>
import NcModal from '@nextcloud/vue/components/NcModal'
import NotePlain from './NotePlain.vue'
import store from '../store.js'

export default {
	name: 'BoardNoteDialog',
	components: { NcModal, NotePlain },
	beforeRouteLeave() {
		return this.prepareToLeave()
	},

	beforeRouteUpdate() {
		return this.prepareToLeave()
	},

	props: {
		noteId: { type: String, required: true },
	},

	data() {
		return { expanded: false, categorySaving: false, titleSaving: false }
	},

	computed: {
		fileSaving() {
			return this.categorySaving || this.titleSaving
		},

		title() {
			return store.notes.getNote(Number(this.noteId))?.title || t('notes', 'Note')
		},
	},

	methods: {
		prepareToLeave() {
			if (this.fileSaving) {
				return false
			}
			return this.$refs.noteEditor?.prepareToClose() ?? true
		},

		onShowChange(show) {
			if (show || this.fileSaving) {
				return
			}
			// A normal open creates a history entry; a direct link has no board
			// entry to return to and must not navigate away from Notes.
			const board = this.$router.resolve({ name: 'board' })
			if (this.$router.options.history.state?.back === board.fullPath) {
				this.$router.back()
			} else {
				this.$router.replace({ name: 'board' })
			}
		},
	},
}
</script>

<style scoped>
.board-note-dialog :deep(.modal-container__content) {
	overscroll-behavior: contain;
}

.board-note-dialog :deep(.modal-container__close) {
	z-index: 4;
}
</style>
