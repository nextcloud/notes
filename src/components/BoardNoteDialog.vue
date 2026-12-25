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
		<NotePlain v-show="!sidebarOpen"
			:key="noteId"
			ref="noteEditor"
			:noteId="noteId"
			inDialog
			:expanded="expanded"
			:inactive="sidebarOpen"
			@toggleFullscreen="expanded = !expanded"
			@categorySaving="categorySaving = $event"
			@titleSaving="titleSaving = $event"
			@deletionPending="deletionPending = $event"
			@noteDeleted="onNoteDeleted"
		/>
		<div v-show="sidebarOpen" class="board-note-sidebar">
			<NoteSidebar ref="sidebar" @update:open="sidebarOpen = $event" />
		</div>
	</NcModal>
</template>

<script>
import NcModal from '@nextcloud/vue/components/NcModal'
import NotePlain from './NotePlain.vue'
import NoteSidebar from './NoteSidebar.vue'
import store from '../store.js'

export default {
	name: 'BoardNoteDialog',
	components: { NcModal, NotePlain, NoteSidebar },
	beforeRouteLeave() {
		return this.prepareToLeave()
	},

	beforeRouteUpdate() {
		return this.prepareToLeave()
	},

	props: {
		noteId: { type: String, required: true },
	},

	emits: ['noteDeleted'],

	data() {
		return { expanded: false, categorySaving: false, titleSaving: false, deletionPending: false, sidebarOpen: false }
	},

	computed: {
		fileSaving() {
			return this.categorySaving || this.titleSaving || this.deletionPending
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

		async onNoteDeleted(note) {
			this.$emit('noteDeleted', note)
			await this.$router.replace({ name: 'board' })
		},

		onShowChange(show) {
			if (show || this.fileSaving) {
				return
			}
			if (this.sidebarOpen) {
				this.$refs.sidebar?.onToggle(false)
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

.board-note-sidebar {
	padding: 44px 16px 16px;
}

.board-note-sidebar :deep(.app-sidebar) {
	position: relative;
	inset: auto;
	width: 100%;
	min-width: 0;
	max-width: none;
	height: auto;
	min-height: min(440px, 60vh);
	border: 0;
}
</style>
