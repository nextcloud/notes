<!--
  - SPDX-FileCopyrightText: 2019 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->

<template>
	<component :is="boardNote ? 'div' : 'NcAppContent'"
		:class="{ loading: loading || isManualSave, 'icon-error': !loading && (!note || note.error), 'board-note-content': boardNote }"
	>
		<p v-if="boardNote && deletingNote && (!note || note.deleting)" class="board-note-status" role="status">
			{{ t('notes', 'Deleting note…') }}
		</p>
		<div v-else-if="boardNote && draftBlocked" class="board-note-status" role="alert">
			<p>{{ t('notes', 'This note cannot be saved right now. Copy your unsaved changes or discard them before closing.') }}</p>
			<NcTextField v-if="titleDraft !== null"
				:modelValue="titleDraft"
				:label="t('notes', 'Title')"
				readonly
			/>
			<textarea v-if="draft"
				:value="draft.body"
				:aria-label="t('notes', 'Unsaved note content')"
				readonly
				rows="8"
			/>
			<NcButton variant="tertiary" @click="undoDrafts">
				{{ t('notes', 'Discard unsaved changes') }}
			</NcButton>
		</div>
		<p v-else-if="boardNote && loading" class="board-note-status">
			{{ t('notes', 'Loading …') }}
		</p>
		<p v-else-if="boardNote && (!note || note.error || note.deleting)" class="board-note-status" role="alert">
			{{ t('notes', 'Unable to load the selected note.') }}
		</p>
		<div v-if="!draftBlocked && !loading && note && !note.error && !note.deleting"
			id="note-container"
			class="note-container"
			:class="{ fullscreen: fullscreen, 'note-container--colored': boardTint, 'note-container--focused': boardNote }"
			:style="boardTint ? { '--note-tint': boardTint } : {}"
		>
			<NcModal v-if="note.conflict && showConflict && !note.readonly" size="full" @close="showConflict = false">
				<div class="conflict-modal">
					<div class="conflict-header">
						<SyncAlertIcon :size="30" fillColor="var(--color-error)" />
						{{ t('notes', 'The note has been changed in another session. Please choose which version should be saved.') }}
					</div>
					<div class="conflict-solutions">
						<ConflictSolution
							:content="bodyOf(note.conflict.content)"
							:reference="bodyOf(note.reference.content)"
							:button="t('notes', 'Use version from server')"
							@chooseSolution="onUseRemoteVersion"
						/>
						<ConflictSolution
							:content="bodyOf(note.content)"
							:reference="bodyOf(note.reference.content)"
							:button="t('notes', 'Use current version')"
							@chooseSolution="onUseLocalVersion"
						/>
					</div>
				</div>
				<NcButton variant="primary" :disabled="copyingConflict" @click="onKeepBoth">
					{{ t('notes', 'Keep both versions') }}
				</NcButton>
			</NcModal>
			<div class="note-controls">
				<div v-if="boardNote" class="note-board-toolbar">
					<BoardColorPicker v-if="!note.readonly"
						:value="noteColor"
						:label="t('notes', 'Color')"
						:disabled="note.unsaved || !!note.conflict || colorSaving || fileSaving"
						@change="changeColor"
					/>
					<BoardCategoryPicker v-if="!note.readonly"
						:value="note.category"
						:label="t('notes', 'Change category')"
						:disabled="!canChangeFile"
						@change="changeCategory"
					/>
					<span v-if="categorySaving" role="status">{{ t('notes', 'Moving note…') }}</span>
					<NcButton variant="tertiary"
						:aria-pressed="displayFavorite"
						:disabled="favoritePending?.saving || fileSaving"
						:aria-label="displayFavorite ? t('notes', 'Remove from favorites') : t('notes', 'Add to favorites')"
						@click="toggleFavorite"
					>
						<template #icon>
							<StarIcon v-if="displayFavorite" :size="20" /><StarOutlineIcon v-else :size="20" />
						</template>
					</NcButton>
					<NcButton variant="tertiary"
						:disabled="fileSaving"
						:aria-label="t('notes', 'Share')"
						:title="t('notes', 'Share')"
						@click="onOpenSidebar('sharing')"
					>
						<template #icon>
							<ShareVariantOutlineIcon :size="20" />
						</template>
					</NcButton>
					<NcButton v-if="!note.readonly"
						variant="tertiary"
						:disabled="(!draft && titleDraft === null) || fileSaving"
						:aria-label="t('notes', 'Undo unsaved changes')"
						@click="undoDrafts"
					>
						<template #icon>
							<UndoIcon :size="20" />
						</template>
					</NcButton>
				</div>
				<span class="action-buttons">
					<NcActions v-model:open="actionsOpen" container=".action-buttons" menuAlign="right">
						<NcActionButton v-if="!note.readonly"
							:title="t('notes', 'CTRL + /')"
							@click="onTogglePreview"
						>
							<template v-if="preview" #icon>
								<PencilOutlineIcon :size="20" />
							</template>
							<template v-else #icon>
								<EyeOutlineIcon :size="20" />
							</template>
							{{ preview ? t('notes', 'Edit') : t('notes', 'Preview') }}
						</NcActionButton>
						<NcActionButton
							:class="{ active: fullscreen || expanded }"
							@click="onToggleDistractionFree"
						>
							<template #icon>
								<FullscreenIcon :size="20" />
							</template>
							{{ fullscreen || expanded ? t('notes', 'Exit full screen') : t('notes', 'Full screen') }}
						</NcActionButton>
						<NcActionButton :disabled="fileSaving" @click="onOpenSidebar('sharing')">
							<template #icon>
								<DockRightIcon :size="20" />
							</template>
							{{ t('notes', 'Open sidebar') }}
						</NcActionButton>
						<NcActionButton v-if="boardNote && note.deletable && !note.readonly"
							:disabled="!canDelete"
							:closeAfterClick="true"
							@click="onDeleteNote"
						>
							<template #icon>
								<DeleteOutlineIcon :size="20" />
							</template>
							{{ t('notes', 'Delete note') }}
						</NcActionButton>
					</NcActions>
					<NcActions v-if="note.readonly">
						<NcActionButton>
							<template #icon>
								<PencilOffOutlineIcon :size="20" />
							</template>
							{{ t('notes', 'Note is read-only. You cannot change it.') }}
						</NcActionButton>
					</NcActions>
					<NcActions v-if="note.saveError && !note.readonly" class="action-error">
						<NcActionButton @click="onManualSave">
							<template #icon>
								<SyncAlertIcon :size="20" fillColor="var(--color-text)" />
							</template>
							{{ t('notes', 'Save failed. Click to retry.') }}
						</NcActionButton>
					</NcActions>
					<NcActions v-if="note.conflict && !note.readonly" class="action-error">
						<NcActionButton @click="showConflict = true">
							<template #icon>
								<SyncAlertIcon :size="20" fillColor="var(--color-text)" />
							</template>
							{{ t('notes', 'Update conflict. Click for resolving manually.') }}
						</NcActionButton>
					</NcActions>
				</span>
			</div>
			<div v-if="boardNote" class="board-note-title">
				<NcTextField
					:modelValue="visibleTitle"
					:label="t('notes', 'Title')"
					:disabled="!canChangeFile"
					@update:modelValue="onTitleEdit"
				/>
				<p class="board-note-created">
					<NoteCreationDate :note="note" />
				</p>
			</div>
			<div class="note-editor" :inert="deletingNote || undefined" @click="enterEditor">
				<div v-show="!visibleContent" class="placeholder">
					{{ preview || note.readonly ? t('notes', 'Empty note') : t('notes', 'Write …') }}
				</div>
				<ThePreview v-if="preview || note.readonly"
					:key="note.readonly"
					:value="visibleContent"
					:noteid="noteId"
					:readonly="note.readonly"
					@input="onEdit"
				/>
				<TheEditor v-else
					ref="bodyEditor"
					:value="visibleContent"
					:noteid="noteId"
					:notecategory="note.category"
					:readonly="note.readonly"
					@input="onEdit"
				/>
			</div>
		</div>
	</component>
</template>

<script>

import { showError } from '@nextcloud/dialogs'
import { emit, subscribe, unsubscribe } from '@nextcloud/event-bus'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcAppContent from '@nextcloud/vue/components/NcAppContent'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcModal from '@nextcloud/vue/components/NcModal'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import DeleteOutlineIcon from 'vue-material-design-icons/DeleteOutline.vue'
import DockRightIcon from 'vue-material-design-icons/DockRight.vue'
import EyeOutlineIcon from 'vue-material-design-icons/EyeOutline.vue'
import FullscreenIcon from 'vue-material-design-icons/Fullscreen.vue'
import PencilOffOutlineIcon from 'vue-material-design-icons/PencilOffOutline.vue'
import PencilOutlineIcon from 'vue-material-design-icons/PencilOutline.vue'
import ShareVariantOutlineIcon from 'vue-material-design-icons/ShareVariantOutline.vue'
import StarIcon from 'vue-material-design-icons/Star.vue'
import StarOutlineIcon from 'vue-material-design-icons/StarOutline.vue'
import SyncAlertIcon from 'vue-material-design-icons/SyncAlert.vue'
import UndoIcon from 'vue-material-design-icons/Undo.vue'
import BoardCategoryPicker from './BoardCategoryPicker.vue'
import BoardColorPicker from './BoardColorPicker.vue'
import ConflictSolution from './ConflictSolution.vue'
import TheEditor from './EditorEasyMDE.vue'
import ThePreview from './EditorMarkdownIt.vue'
import NoteCreationDate from './NoteCreationDate.vue'
import { canDeleteBoardNote, canMoveBoardNote } from '../BoardCategories.js'
import { colorFor, editDocument, prepareDraftSave, visibleBody } from '../BoardMetadata.js'
import { SYNCED_BOARD_COLORS } from '../BoardPreferences.js'
import { config } from '../config.js'
import logger from '../Logger.js'
import { confirmAndDeleteBoardNote, conflictSolutionKeepBoth, conflictSolutionLocal, conflictSolutionRemote, fetchNote, moveBoardCategories, queueCommand, refreshNote, saveNoteManually, setBoardColor, setTitle, toggleBoardFavorite } from '../NotesService.js'
import store from '../store.js'
import { routeIsNewNote } from '../Util.js'

export default {
	name: 'NotePlain',

	components: {
		ConflictSolution,
		NoteCreationDate,
		BoardColorPicker,
		BoardCategoryPicker,
		NcButton,
		StarIcon,
		StarOutlineIcon,
		UndoIcon,
		DeleteOutlineIcon,
		DockRightIcon,
		ShareVariantOutlineIcon,
		PencilOutlineIcon,
		EyeOutlineIcon,
		FullscreenIcon,
		NcActions,
		NcActionButton,
		NcAppContent,
		NcModal,
		NcTextField,
		PencilOffOutlineIcon,
		SyncAlertIcon,
		TheEditor,
		ThePreview,
	},

	props: {
		noteId: {
			type: String,
			required: true,
		},

		inDialog: { type: Boolean, default: false },
		expanded: { type: Boolean, default: false },
		inactive: { type: Boolean, default: false },
	},

	emits: ['toggleFullscreen', 'categorySaving', 'titleSaving', 'deletionPending', 'noteDeleted'],

	setup() {
		return {
			isMobile: useIsMobile(),
		}
	},

	data() {
		return {
			loading: false,
			fullscreen: false,
			preview: false,
			actionsOpen: false,
			autosaveTimer: null,
			autotitleTimer: null,
			refreshTimer: null,
			etag: null,
			showConflict: false,
			draft: null,
			titleDraft: null,
			titleSaving: false,
			colorSaving: false,
			categorySaving: false,
			disposed: false,
			copyingConflict: false,
			deletingNote: false,
		}
	},

	computed: {
		note() {
			return store.notes.getNote(parseInt(this.noteId))
		},

		visibleContent() {
			return this.draft?.body ?? visibleBody(this.note?.content)
		},

		boardNote() {
			return this.inDialog
		},

		fileSaving() {
			return this.categorySaving || this.titleSaving || this.deletingNote
		},

		canChangeFile() {
			return canMoveBoardNote(this.note) && !this.fileSaving && !this.colorSaving && !this.favoritePending
		},

		canDelete() {
			return canDeleteBoardNote(this.note) && !this.fileSaving && !this.colorSaving && !this.favoritePending
		},

		draftBlocked() {
			return this.boardNote && Boolean(this.draft || this.titleDraft !== null)
				&& (!this.note || this.note.readonly || this.note.error || this.note.deleting)
		},

		visibleTitle() {
			return this.titleDraft ?? this.title
		},

		noteColor() {
			return this.note ? colorFor(this.note) : ''
		},

		boardTint() {
			return this.boardNote ? SYNCED_BOARD_COLORS[this.noteColor] ?? null : null
		},

		favoritePending() {
			return store.notes.favoritePending[this.note?.id]
		},

		displayFavorite() {
			return this.favoritePending?.favorite ?? Boolean(this.note?.favorite)
		},

		title() {
			return this.note ? this.note.title : ''
		},

		isNewNote() {
			return routeIsNewNote(this.$route)
		},

		isManualSave() {
			return store.app.isManualSave
		},
	},

	watch: {
		noteId() {
			this.fetchData()
		},

		inactive(inactive) {
			if (!inactive) {
				this.$nextTick(() => this.$refs.bodyEditor?.refresh())
			}
		},

		title: 'onUpdateTitle',
		'note.conflict': function(newConflict) {
			if (newConflict) {
				this.showConflict = true
			}
		},
	},

	created() {
		this.fetchData()
		window.addEventListener('beforeunload', this.onBeforeUnload)
		document.addEventListener('webkitfullscreenchange', this.onDetectFullscreen)
		document.addEventListener('mozfullscreenchange', this.onDetectFullscreen)
		document.addEventListener('fullscreenchange', this.onDetectFullscreen)
		document.addEventListener('keydown', this.onKeyPress)
		document.addEventListener('visibilitychange', this.onVisibilityChange)
		subscribe('files_versions:restore:requested', this.onFileRestoreRequested)
		subscribe('files_versions:restore:restored', this.onFileRestored)
		subscribe('files_versions:restore:failed', this.onFileRestoreFailed)
	},

	beforeUnmount() {
		this.disposed = true
		this.saveDraft()
		window.removeEventListener('beforeunload', this.onBeforeUnload)
	},

	unmounted() {
		this.stopRefreshTimer()
		document.removeEventListener('webkitfullscreenchange', this.onDetectFullscreen)
		document.removeEventListener('mozfullscreenchange', this.onDetectFullscreen)
		document.removeEventListener('fullscreenchange', this.onDetectFullscreen)
		document.removeEventListener('keydown', this.onKeyPress)
		document.removeEventListener('visibilitychange', this.onVisibilityChange)
		this.onUpdateTitle(null)
		unsubscribe('files_versions:restore:requested', this.onFileRestoreRequested)
		unsubscribe('files_versions:restore:restored', this.onFileRestored)
		unsubscribe('files_versions:restore:failed', this.onFileRestoreFailed)
	},

	methods: {
		fetchData() {
			this.saveDraft()
			this.etag = null
			this.stopRefreshTimer()

			if (this.isMobile) {
				emit('toggle-navigation', { open: false })
			}

			this.onUpdateTitle(this.title)
			this.loading = true
			this.preview = !this.boardNote && store.app.settings.noteMode === 'preview' && !this.isNewNote
			fetchNote(parseInt(this.noteId))
				.then((note) => {
					if (this.boardNote && note.readonly) {
						this.preview = true
					}
					if (note.error) {
						showError(t('notes', 'Error from Nextcloud server: {msg}', { msg: note.errorType }))
					}
					this.startRefreshTimer()
				})
				.catch(() => {
					// note not found
				})
				.then(() => {
					this.loading = false
				})
		},

		onUpdateTitle(title) {
			const defaultTitle = store.app.documentTitle
			if (title) {
				document.title = title + ' - ' + defaultTitle
			} else {
				document.title = defaultTitle
			}
		},

		onTogglePreview() {
			if (!this.note || this.note.readonly || this.fileSaving) {
				return
			}
			this.preview = !this.preview
			this.actionsOpen = false
		},

		onOpenSidebar(tab = 'sharing') {
			if (this.fileSaving) {
				return
			}
			this.actionsOpen = false
			emit('notes:sidebar:open', { noteId: this.noteId, tab })
		},

		async onDeleteNote() {
			if (!this.boardNote || !this.canDelete) {
				return
			}
			this.actionsOpen = false
			this.deletingNote = true
			this.$emit('deletionPending', true)
			try {
				await confirmAndDeleteBoardNote(this.note.id, (deleted) => {
					this.undoDrafts()
					this.deletingNote = false
					this.$emit('deletionPending', false)
					this.$emit('noteDeleted', deleted)
				})
			} finally {
				if (this.deletingNote) {
					this.deletingNote = false
					this.$emit('deletionPending', false)
				}
			}
		},

		onDetectFullscreen() {
			this.fullscreen = document.fullScreen || document.mozFullScreen || document.webkitIsFullScreen
		},

		onToggleDistractionFree() {
			if (this.boardNote) {
				this.actionsOpen = false
				this.$emit('toggleFullscreen')
				return
			}
			function launchIntoFullscreen(element) {
				if (element.requestFullscreen) {
					element.requestFullscreen()
				} else if (element.mozRequestFullScreen) {
					element.mozRequestFullScreen()
				} else if (element.webkitRequestFullscreen) {
					element.webkitRequestFullscreen()
				} else if (element.msRequestFullscreen) {
					element.msRequestFullscreen()
				}
			}

			function exitFullscreen() {
				if (document.exitFullscreen) {
					document.exitFullscreen()
				} else if (document.mozCancelFullScreen) {
					document.mozCancelFullScreen()
				} else if (document.webkitExitFullscreen) {
					document.webkitExitFullscreen()
				}
			}

			if (this.fullscreen) {
				exitFullscreen()
			} else {
				launchIntoFullscreen(document.getElementById('note-container'))
			}
			this.actionsOpen = false
		},

		onVisibilityChange() {
			if (document.visibilityState === 'visible') {
				this.stopRefreshTimer()
				this.refreshNote()
			}
		},

		stopRefreshTimer() {
			if (this.refreshTimer !== null) {
				clearTimeout(this.refreshTimer)
				this.refreshTimer = null
			}
		},

		startRefreshTimer() {
			this.stopRefreshTimer()
			if (this.disposed) {
				return
			}
			const interval = document.visibilityState === 'visible' ? config.interval.note.refresh : config.interval.note.refreshHidden
			this.refreshTimer = setTimeout(() => {
				this.refreshTimer = null
				this.refreshNote()
			}, interval * 1000)
		},

		async refreshNote() {
			try {
				if (!this.note || this.fileSaving || this.disposed) {
					return
				}
				if (this.note.unsaved && !this.note.conflict) {
					return
				}

				const etag = await refreshNote(parseInt(this.noteId), this.etag)
				if (etag) {
					this.etag = etag
					this.$forceUpdate()
				}
			} finally {
				this.startRefreshTimer()
			}
		},

		bodyOf: visibleBody,
		toggleFavorite() {
			toggleBoardFavorite(this.note.id)
		},

		async changeColor(color) {
			if (this.colorSaving || this.fileSaving || !this.note || this.note.readonly) {
				return
			}
			this.colorSaving = true
			try {
				await setBoardColor(this.note.id, color)
			} catch {
				showError(t('notes', 'Could not save board preferences. Please try again.'))
			} finally {
				this.colorSaving = false
			}
		},

		async changeCategory(category) {
			if (!this.canChangeFile) {
				return
			}
			const noteId = this.note.id
			this.categorySaving = true
			this.$emit('categorySaving', true)
			try {
				const result = await moveBoardCategories([noteId], category)
				if (result.failed.length) {
					showError(t('notes', 'Could not change category. Please try again.'))
				} else {
					this.rebaseBodyDraft(noteId)
				}
			} finally {
				this.categorySaving = false
				this.$emit('categorySaving', false)
			}
		},

		// Native renames and category moves can change the ETag without changing
		// the body. Preserve the draft, but do not mask a concurrent text edit.
		rebaseBodyDraft(noteId) {
			if (this.draft?.id === noteId && !this.note.error && this.note.etag
				&& visibleBody(this.draft.base.content) === visibleBody(this.note.content)) {
				this.draft.base = { ...this.note }
			}
		},

		onTitleEdit(title) {
			if (this.canChangeFile) {
				this.titleDraft = title === this.title ? null : title
			}
		},

		undoDrafts() {
			this.draft = null
			this.titleDraft = null
		},

		prepareToClose() {
			if (this.draftBlocked) {
				showError(t('notes', 'Copy or discard your unsaved changes before closing.'))
				return false
			}
			return this.savePendingTitle()
		},

		async savePendingTitle() {
			if (this.titleDraft === null) {
				return true
			}
			const title = this.titleDraft.trim()
			if (title === this.title) {
				this.titleDraft = null
				return true
			}
			if (!title) {
				showError(t('notes', 'The title must not be empty.'))
				return false
			}
			if (!this.canChangeFile) {
				showError(t('notes', 'Error while renaming note.'))
				return false
			}
			const noteId = this.note.id
			this.titleSaving = true
			this.$emit('titleSaving', true)
			try {
				await setTitle(noteId, title)
				this.titleDraft = null
				this.rebaseBodyDraft(noteId)
				return true
			} catch {
				// Keep the pending title and body so the user can retry or undo.
				return false
			} finally {
				this.titleSaving = false
				this.$emit('titleSaving', false)
			}
		},

		enterEditor(event) {
			if (this.boardNote && this.preview && !this.fileSaving && !this.note.readonly && !event.target.closest('a, button, input, label, .task-list-item')) {
				this.preview = false
			}
		},

		onBeforeUnload(event) {
			if (this.draft || this.titleDraft !== null || this.fileSaving) {
				event.preventDefault()
				event.returnValue = ''
			}
		},

		saveDraft() {
			const draft = this.draft
			if (!draft) {
				return
			}
			this.draft = null
			const update = prepareDraftSave(draft, store.notes.getNote(draft.id))
			if (!update) {
				return
			}
			store.notes.updateNote(update)
			store.notes.setNoteAttribute({ noteId: draft.id, attribute: 'reference', value: update.reference })
			queueCommand(draft.id, 'content')
			if (draft.autotitle) {
				queueCommand(draft.id, 'autotitle')
			}
		},

		onEdit(newContent) {
			if (!this.note || this.note.readonly || this.deletingNote || this.visibleContent === newContent) {
				return
			}
			if (this.boardNote) {
				if (!this.draft) {
					this.draft = { id: this.note.id, base: { ...this.note }, body: newContent, autotitle: this.isNewNote }
				} else {
					this.draft.body = newContent
				}
				if (newContent === visibleBody(this.draft.base.content)) {
					this.draft = null
				}
				return
			}
			if (this.visibleContent !== newContent) {
				this.stopRefreshTimer()
				const note = {
					...this.note,
					content: editDocument(this.note.content, newContent, this.note),
					unsaved: true,
				}
				store.notes.updateNote(note)
				this.$forceUpdate()

				// queue auto saving note content
				if (this.autosaveTimer === null) {
					this.autosaveTimer = setTimeout(() => {
						this.autosaveTimer = null
						queueCommand(note.id, 'content')
					}, config.interval.note.autosave * 1000)
				}

				// (re-) start auto refresh timer
				// TODO should be after save is finished
				this.startRefreshTimer()

				// stop old autotitle timer
				if (this.autotitleTimer !== null) {
					clearTimeout(this.autotitleTimer)
					this.autotitleTimer = null
				}
				// start autotitle timer if note is new
				if (this.isNewNote) {
					this.autotitleTimer = setTimeout(() => {
						this.autotitleTimer = null
						if (this.isNewNote) {
							queueCommand(note.id, 'autotitle')
						}
					}, config.interval.note.autotitle * 1000)
				}
			}
		},

		onKeyPress(event) {
			if (this.inactive || !this.note || this.note.readonly || this.fileSaving) {
				return
			}
			if (event.ctrlKey || event.metaKey) {
				switch (event.key.toLowerCase()) {
					case 's':
						event.preventDefault()
						this.onManualSave()
						break
					case '/':
						event.preventDefault()
						this.onTogglePreview()
						break
				}
			}
		},

		async onManualSave() {
			if (this.fileSaving || !this.note || this.note.readonly) {
				return
			}
			if (this.boardNote && !await this.prepareToClose()) {
				return
			}
			if (this.boardNote && !this.note.saveError) {
				this.saveDraft()
				return
			}
			const note = {
				...this.note,
			}
			store.notes.updateNote(note)
			saveNoteManually(this.note.id)
		},

		async onKeepBoth() {
			if (this.copyingConflict) {
				return
			}
			this.copyingConflict = true
			try {
				await conflictSolutionKeepBoth(this.note)
				this.showConflict = false
			} catch {
				// The creation service reports the error and the local version is retained.
			} finally {
				this.copyingConflict = false
			}
		},

		onUseLocalVersion() {
			logger.debug('conflict solution: use local version')
			conflictSolutionLocal(this.note)
			this.showConflict = false
		},

		onUseRemoteVersion() {
			logger.debug('conflict solution: use remote version')
			conflictSolutionRemote(this.note)
			this.showConflict = false
		},

		// the node of a restore carries a numeric fileid, a version a string fileId
		isCurrentNote(fileId) {
			return this.note && Number(fileId) === this.note.id
		},

		onFileRestoreRequested({ node }) {
			if (!this.isCurrentNote(node?.fileid)) {
				return
			}

			this.loading = true
		},

		onFileRestoreFailed(version) {
			if (!this.isCurrentNote(version?.fileId)) {
				return
			}

			this.loading = false
		},

		async onFileRestored({ node }) {
			if (!this.isCurrentNote(node?.fileid)) {
				return
			}

			try {
				await this.refreshNote()
			} finally {
				this.loading = false
			}
		},
	},
}
</script>

<style scoped>
.note-container {
	min-height: 100%;
	width: 100%;
	background-color: var(--color-main-background);
}

.note-editor {
	max-width: 47em;
	font-size: 16px;
	padding: 1em;
	padding-bottom: 0;
}

.note-container--colored {
	background-color: var(--note-tint);
}

.note-container--colored :deep(.CodeMirror) {
	background-color: transparent;
	color: var(--color-main-text);
}

.note-board-toolbar {
	display: flex;
	align-items: center;
	gap: 8px;
	flex-wrap: wrap;
	padding: 12px 16px;
	margin-inline-end: 48px;
}

/* center editor on large screens */
@media (min-width: 1600px) {
	.note-editor {
		margin: 0 auto;
	}
	.note-container {
		padding-inline-end: 250px;
		transition-duration: var(--animation-quick);
		transition-property: padding-inline-end;
	}
}

.note-container--focused {
	padding-inline-end: 0;
}

.note-container--focused .note-editor {
	margin-inline: auto;
}

.board-note-content {
	min-width: 0;
}

.board-note-title {
	margin: 16px 24px 0;
}

.board-note-title :deep(input) {
	font-size: 1.2rem;
	font-weight: 600;
}

.board-note-created {
	margin-block-start: 4px;
	font-size: 0.85rem;
	color: var(--color-text-maxcontrast);
}

.board-note-status textarea {
	width: 100%;
	box-sizing: border-box;
}

.board-note-status {
	padding: 24px 58px 24px 20px;
}

.note-container--focused .note-controls {
	display: flex;
	align-items: flex-start;
	position: sticky;
	top: 0;
	z-index: 3;
	padding-inline-end: 48px;
	border-block-end: 1px solid var(--color-border);
	background: var(--color-main-background);
}

.note-container--focused.note-container--colored .note-controls {
	background-color: var(--note-tint);
}

.note-container--focused .note-board-toolbar {
	flex: 1;
	min-width: 0;
	margin-inline-end: 0;
	padding: 8px 12px;
}

.note-container--focused .action-buttons {
	position: static;
	margin: 8px 0;
	height: auto;
}

.note-container--focused .note-editor {
	padding: 16px 24px 24px;
	max-width: none;
}

.note-container--focused :deep(.upload-button) {
	position: static;
	display: flex;
	justify-content: flex-end;
	margin-inline-end: 0;
}

.note-container--focused :deep(.markdown-editor) {
	padding-bottom: 32px;
}

/* distraction free styles */
.note-container.fullscreen {
	width: 100vw;
	height: 100vh;
	overflow-y: auto;
	padding: 0;
}

.note-container.fullscreen .note-editor {
	margin: 0 auto;
}

/* placeholder */
.placeholder {
	position: absolute;
	padding: 1em;
	opacity: 0.5;
}

/* main editor button */
.action-buttons {
	position: fixed;
	top: 50px;
	inset-inline-end: 20px;
	width: var(--default-clickable-area);
	margin-top: 1em;
	z-index: 2000;
}

.action-buttons .action-error {
	background-color: var(--color-error);
	margin-top: 1ex;
}

.note-container.fullscreen .action-buttons {
	top: 0px;
}

/* Conflict Modal */
.conflict-modal {
	width: 70vw;
	margin: auto;
}

.conflict-header {
	padding: 1ex 1em;
}

.conflict-solutions {
	display: flex;
	flex-direction: row-reverse;
	max-height: 75vh;
	overflow-y: auto;
}

@media (max-width: 60em) {
	.conflict-solutions {
		flex-direction: column;
	}
}

</style>
