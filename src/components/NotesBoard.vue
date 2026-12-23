<!--
  - SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcAppContent>
		<section class="notes-board" :inert="dialogOpen || undefined">
			<header class="notes-board__toolbar">
				<h2>{{ t('notes', 'Note board') }} <small>{{ t('notes', 'Experimental') }}</small></h2>
				<NcTextField v-model="search" :disabled="changingNotes" :label="t('notes', 'Search for notes')" />
				<NcButton variant="primary"
					:aria-expanded="composerOpen"
					:disabled="composerOpen || creating || selecting || changingNotes"
					@click="composerOpen = true"
				>
					<template #icon>
						<PlusIcon :size="20" />
					</template>
					{{ t('notes', 'New note') }}
				</NcButton>
				<NcButton v-if="!selecting"
					variant="secondary"
					:disabled="!boardReady || savingMetadata || !!dragging || changingNotes"
					@click="selecting = true"
				>
					<template #icon>
						<CheckboxMultipleOutlineIcon :size="20" />
					</template>
					{{ t('notes', 'Select notes') }}
				</NcButton>
			</header>
			<div v-if="selecting"
				class="notes-board__selection"
				role="group"
				:aria-label="t('notes', 'Selected notes')"
			>
				<span aria-live="polite">{{ n('notes', '%n note selected', '%n notes selected', selectedNotes.length) }}</span>
				<BoardCategoryPicker
					:label="t('notes', 'Change category of selected notes')"
					:disabled="!selectedNotes.length || changingNotes || savingMetadata"
					@change="moveSelection"
				/>
				<BoardColorPicker :value="selectionColor"
					:label="t('notes', 'Color for selected notes')"
					:disabled="!selectedNotes.length || changingNotes || savingMetadata"
					@change="colorSelection"
				/>
				<NcButton variant="tertiary" :disabled="changingNotes" @click="clearSelection">
					{{ t('notes', 'Cancel') }}
				</NcButton>
			</div>
			<p v-if="changingNotes" role="status">
				{{ noteOperationLabel }}
			</p>
			<p v-if="noteOperationError" role="alert">
				{{ noteOperationError }}
			</p>
			<p v-if="boardError" role="alert">
				{{ boardError }}
				<NcButton v-if="!boardReady" @click="loadBoard">
					{{ t('notes', 'Retry') }}
				</NcButton>
			</p>
			<p class="notes-board__hint">
				{{ t('notes', 'Drag notes by their handle or empty space. Reset a fixed position to sort by date again.') }}
			</p>
			<form v-if="composerOpen" class="notes-board__composer" @submit.prevent="create">
				<NcTextField v-model="draftTitle" :disabled="creating" :label="t('notes', 'Title')" />
				<label for="board-draft">{{ t('notes', 'Note content') }}</label>
				<textarea id="board-draft"
					v-model="draftContent"
					:disabled="creating"
					rows="4"
				/>
				<div class="notes-board__composer-actions">
					<NcButton variant="secondary"
						type="button"
						:disabled="creating"
						@click="draftContent += (draftContent ? '\n' : '') + '- [ ] '"
					>
						{{ t('notes', 'Add checklist item') }}
					</NcButton>
					<NcButton variant="tertiary"
						type="button"
						:disabled="creating"
						@click="cancelCreate"
					>
						{{ t('notes', 'Cancel') }}
					</NcButton>
					<NcButton variant="primary" type="submit" :disabled="creating || (!draftTitle.trim() && !draftContent.trim())">
						{{ t('notes', 'Save') }}
					</NcButton>
				</div>
			</form>
			<p v-if="!boardReady && !boardError">
				{{ t('notes', 'Loading …') }}
			</p>
			<section v-for="group in sections" :key="group.key" class="notes-board__section">
				<h3>{{ group.label }} <span class="notes-board__count">{{ group.notes.length }}</span></h3>
				<div v-masonry-layout
					class="notes-board__grid"
					@dragover="onDragOver(group, $event)"
					@drop="onDrop(group, $event)"
				>
					<div v-for="(note, index) in group.notes.slice(0, visible[group.key])"
						:key="note.id"
						:data-note-id="note.id"
						class="notes-board__item"
						:class="{ 'notes-board__item--dragging': dragging?.id === note.id }"
						:style="{ order: previewOrder[note.id] ?? index }"
					>
						<NoteBoardCard :note="note"
							:color="colorFor(note)"
							:colorDisabled="!boardReady || savingMetadata"
							:selecting="selecting"
							:selected="selectedIds.includes(note.id)"
							:interactionDisabled="changingNotes"
							:dragEnabled="canDrag(note)"
							@dragstart="startDrag(note, $event)"
							@dragend="clearDrag"
							@select="toggleSelection(note)"
							@category="moveCategories([note.id], $event)"
							@color="setColor(note.id, $event)"
							@delete="removeNote(note.id)"
						/>
						<div class="notes-board__move">
							<NcButton v-if="isManuallyPlaced(note)"
								variant="tertiary"
								:disabled="!canDrag(note)"
								:aria-label="t('notes', 'Reset position of {title}', { title: note.title })"
								@click="resetPosition(note.id)"
							>
								{{ t('notes', 'Reset position') }}
							</NcButton>
							<span class="notes-board__handle"
								:draggable="canDrag(note)"
								:class="{ 'notes-board__handle--disabled': !canDrag(note) }"
								:title="t('notes', 'Drag to move')"
								aria-hidden="true"
								@dragstart="startDrag(note, $event)"
								@dragend="clearDrag"
							>⠿</span>
						</div>
					</div>
				</div>
				<div v-if="!dragging && group.notes.length > visible[group.key]"
					:key="visible[group.key]"
					v-load-next-batch="() => loadMore(group.key)"
					class="notes-board__sentinel"
					aria-hidden="true"
				/>
			</section>
			<p v-if="boardReady && !sections.length" class="notes-board__empty">
				{{ t('notes', 'No notes found') }}
			</p>
		</section>
		<RouterView @noteDeleted="$emit('noteDeleted', $event)" />
	</NcAppContent>
</template>

<script>
import { showSuccess } from '@nextcloud/dialogs'
import NcAppContent from '@nextcloud/vue/components/NcAppContent'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import CheckboxMultipleOutlineIcon from 'vue-material-design-icons/CheckboxMultipleOutline.vue'
import PlusIcon from 'vue-material-design-icons/Plus.vue'
import BoardCategoryPicker from './BoardCategoryPicker.vue'
import BoardColorPicker from './BoardColorPicker.vue'
import NoteBoardCard from './NoteBoardCard.vue'
import { canDeleteBoardNote, canMoveBoardNote } from '../BoardCategories.js'
import { loadNextBatch, masonryDropTarget, masonryLayout } from '../BoardMasonry.js'
import { colorFor, placement } from '../BoardMetadata.js'
import { groupBoardNotes, planMetadataMove, planMetadataReset, previewMetadataMove, setBoardDragData, validBoardColor } from '../BoardPreferences.js'
import { confirmAndDeleteBoardNote, createNote, fetchNotes, loadBoardDocuments, moveBoardCategories, saveBoardMetadata, setBoardColor, setBoardColors } from '../NotesService.js'
import store from '../store.js'

const BATCH_SIZE = 24
const initialVisible = () => ({ favorites: BATCH_SIZE, others: BATCH_SIZE })

export default {
	name: 'NotesBoard',
	components: { NcAppContent, NcButton, NcTextField, PlusIcon, CheckboxMultipleOutlineIcon, BoardCategoryPicker, BoardColorPicker, NoteBoardCard },
	directives: { masonryLayout, loadNextBatch },

	beforeRouteLeave() {
		if (this.changingNotes || this.creating) {
			return false
		}
		if (this.draftTitle.trim() || this.draftContent.trim()) {
			return window.confirm(t('notes', 'Discard unsaved note?'))
		}
		return true
	},

	emits: ['noteDeleted'],

	data() {
		return {
			search: store.app.searchText,
			selecting: false,
			selectedIds: [],
			noteOperation: null,
			noteOperationError: '',
			visible: initialVisible(),
			creating: false,
			composerOpen: false,
			draftTitle: '',
			draftContent: '',
			boardReady: false,
			savingMetadata: false,
			refreshTimer: null,
			boardError: '',
			dragging: null,
			dropPlan: null,
			dragTargets: [],
			previewOrder: {},
		}
	},

	computed: {
		category() {
			return store.notes.getSelectedCategory()
		},

		dialogOpen() {
			return this.$route.name === 'board-note'
		},

		changingNotes() {
			return this.noteOperation !== null
		},

		noteOperationLabel() {
			switch (this.noteOperation) {
				case 'color': return t('notes', 'Changing note colors…')
				case 'delete': return t('notes', 'Deleting note…')
				default: return t('notes', 'Moving notes…')
			}
		},

		selectionColor() {
			const colors = new Set(this.selectedNotes.map(colorFor))
			return colors.size === 1 ? colors.values().next().value : null
		},

		selectedNotes() {
			return this.sections.flatMap((group) => group.notes).filter((note) => this.selectedIds.includes(note.id))
		},

		sections() {
			if (!this.boardReady) {
				return []
			}
			const visibleIds = new Set(store.notes.getFilteredNotes().map((note) => note.id))
			const { favorites, others } = groupBoardNotes(store.notes.notes)
			const visibleFavorites = favorites.filter((note) => visibleIds.has(note.id))
			const visibleOthers = others.filter((note) => visibleIds.has(note.id))
			return [
				{ key: 'favorites', label: t('notes', 'Favorites'), notes: visibleFavorites },
				{ key: 'others', label: t('notes', 'Other notes'), notes: visibleOthers },
			].filter((group) => group.notes.length)
		},
	},

	watch: {
		search(value) {
			this.clearDrag()
			store.app.updateSearchText(value)
			this.visible = initialVisible()
			this.clearSelection()
		},

		category() {
			this.clearDrag()
			this.visible = initialVisible()
			this.clearSelection()
		},
	},

	mounted() {
		this.loadBoard()
		window.addEventListener('beforeunload', this.onBeforeUnload)
		this.refreshTimer = setInterval(() => this.refreshBoard(), 30000)
	},

	beforeUnmount() {
		this.clearDrag()
		store.app.updateSearchText('')
		window.removeEventListener('beforeunload', this.onBeforeUnload)
		clearInterval(this.refreshTimer)
	},

	methods: {
		clearSelection() {
			this.selecting = false
			this.selectedIds = []
		},

		toggleSelection(note) {
			if (!this.selecting || this.changingNotes) {
				return
			}
			if (this.selectedIds.includes(note.id)) {
				this.selectedIds = this.selectedIds.filter((id) => id !== note.id)
			} else if (canMoveBoardNote(note) && !store.notes.favoritePending[note.id]) {
				this.selectedIds.push(note.id)
			}
		},

		async moveSelection(category) {
			const result = await this.moveCategories(this.selectedNotes.map((note) => note.id), category)
			if (result && this.selecting) {
				this.selectedIds = result.failed
				if (!result.failed.length) {
					this.clearSelection()
				}
			}
		},

		async colorSelection(color) {
			const ids = this.selectedNotes.map((note) => note.id)
			if (!this.selecting || !ids.length || !this.boardReady || this.changingNotes || this.savingMetadata || this.dragging || this.dialogOpen) {
				return
			}
			this.noteOperationError = ''
			this.noteOperation = 'color'
			try {
				const result = await setBoardColors(ids, color)
				if (result.updated.length) {
					showSuccess(n('notes', 'Color set for %n note', 'Color set for %n notes', result.updated.length))
				}
				if (result.failed.length) {
					this.noteOperationError = n('notes', 'Could not change the color of %n note. Please try again.', 'Could not change the color of %n notes. Please try again.', result.failed.length)
				}
			} finally {
				this.noteOperation = null
			}
		},

		async moveCategories(ids, category) {
			if (!ids.length || !this.boardReady || this.changingNotes || this.savingMetadata || this.dragging || this.dialogOpen) {
				return
			}
			this.noteOperationError = ''
			this.noteOperation = 'category'
			try {
				const result = await moveBoardCategories(ids, category)
				if (result.moved.length) {
					showSuccess(n('notes', '%n note moved', '%n notes moved', result.moved.length))
				}
				if (result.failed.length) {
					this.noteOperationError = n('notes', 'Could not move %n note. Please try again.', 'Could not move %n notes. Please try again.', result.failed.length)
				}
				return result
			} finally {
				this.noteOperation = null
			}
		},

		loadMore(groupKey) {
			if (!this.dragging) {
				this.visible[groupKey] += BATCH_SIZE
			}
		},

		async loadBoard() {
			this.boardError = ''
			try {
				await loadBoardDocuments()
				this.boardReady = true
			} catch {
				this.boardError = t('notes', 'Could not load notes.')
			}
		},

		colorFor,
		isManuallyPlaced(note) {
			return Boolean(placement(note))
		},

		async refreshBoard() {
			if (!this.boardReady || this.savingMetadata || this.dragging || this.dialogOpen || this.changingNotes) {
				return
			}
			this.savingMetadata = true
			try {
				await fetchNotes()
				await loadBoardDocuments()
			} catch {
				this.boardError = t('notes', 'Could not load notes.')
			} finally {
				this.savingMetadata = false
			}
		},

		async saveChanges(changes) {
			if (!this.boardReady || this.savingMetadata || this.changingNotes || this.selecting || !changes) {
				return
			}
			this.savingMetadata = true
			this.boardError = ''
			try {
				for (const change of changes) {
					await saveBoardMetadata(change.id, change.fields)
				}
			} catch {
				this.boardError = t('notes', 'Could not save note settings. Please try again.')
			} finally {
				this.savingMetadata = false
			}
		},

		resetPosition(id) {
			const note = store.notes.getNote(id)
			if (note && this.canDrag(note)) {
				this.saveChanges(planMetadataReset(note))
			}
		},

		async setColor(id, color) {
			const note = store.notes.getNote(id)
			if (!this.boardReady || this.savingMetadata || this.changingNotes || this.selecting || !note || note.readonly || !validBoardColor(color)) {
				return
			}
			this.savingMetadata = true
			try {
				await setBoardColor(id, color)
			} catch {
				this.boardError = t('notes', 'Could not save note settings. Please try again.')
			} finally {
				this.savingMetadata = false
			}
		},

		canDrag(note) {
			return this.boardReady && !this.savingMetadata && !this.changingNotes && !this.selecting && !this.dialogOpen && canMoveBoardNote(note) && !store.notes.favoritePending[note.id]
		},

		startDrag(note, event) {
			if (!this.canDrag(note)) {
				event.preventDefault()
				return
			}
			const grid = event.target.closest('.notes-board__grid')
			if (!grid) {
				return
			}
			const style = getComputedStyle(grid)
			const origin = grid.getBoundingClientRect()
			this.dragTargets = [...grid.querySelectorAll('[data-note-id]')].map((element) => {
				const rect = element.getBoundingClientRect()
				return { id: Number(element.dataset.noteId), left: rect.left - origin.left, top: rect.top - origin.top, width: rect.width, height: rect.height }
			})
			// A shorter preview must not remove any of the original drop area.
			grid.style.minHeight = origin.height + 'px'
			this.dragging = { id: note.id, favorite: Boolean(note.favorite), gap: parseFloat(style.columnGap) || 0, grid, targetKey: null }
			setBoardDragData(event.dataTransfer, note.id)
		},

		updateDropPlan(group, event, force = false) {
			if (!this.dragging || this.savingMetadata) {
				return
			}
			if ((group.key === 'favorites') !== this.dragging.favorite) {
				if (this.dragging.targetKey === null) {
					return
				}
				this.dragging.targetKey = null
				this.dropPlan = null
				this.previewOrder = {}
				return
			}
			event.preventDefault()
			event.dataTransfer.dropEffect = 'move'
			const origin = event.currentTarget.getBoundingClientRect()
			const target = masonryDropTarget(this.dragTargets, event.clientX - origin.left, event.clientY - origin.top, this.dragging.gap)
			const targetKey = target ? target.id + ':' + target.after : null
			if (!force && this.dragging.targetKey === targetKey) {
				return
			}
			this.dragging.targetKey = targetKey
			const changes = target && target.id !== this.dragging.id
				? planMetadataMove(store.notes.notes, this.dragging.id, target.id, target.after)
				: null
			this.dropPlan = changes?.every((change) => this.canDrag(store.notes.getNote(change.id))) ? changes : null
			this.previewOrder = this.dropPlan
				? Object.fromEntries(previewMetadataMove(store.notes.notes, this.dropPlan).filter((note) => Boolean(note.favorite) === this.dragging.favorite).map((note, index) => [note.id, index]))
				: {}
		},

		onDragOver(group, event) {
			this.updateDropPlan(group, event)
		},

		onDrop(group, event) {
			if (!this.dragging || (group.key === 'favorites') !== this.dragging.favorite) {
				return
			}
			event.preventDefault()
			event.stopPropagation()
			this.updateDropPlan(group, event, true)
			const changes = this.dropPlan
			this.clearDrag()
			if (changes) {
				this.saveChanges(changes)
			}
		},

		clearDrag() {
			this.dragging?.grid.style.removeProperty('min-height')
			this.dragging = null
			this.dropPlan = null
			this.dragTargets = []
			this.previewOrder = {}
		},

		onBeforeUnload(event) {
			if (this.changingNotes || this.draftTitle.trim() || this.draftContent.trim()) {
				event.preventDefault()
				event.returnValue = ''
			}
		},

		async removeNote(id) {
			if (!this.boardReady || this.savingMetadata || this.changingNotes || this.selecting || this.dialogOpen
				|| this.dragging || !canDeleteBoardNote(store.notes.getNote(id))) {
				return
			}
			this.noteOperation = 'delete'
			this.noteOperationError = ''
			try {
				const deleted = await confirmAndDeleteBoardNote(id)
				if (deleted) {
					this.$emit('noteDeleted', deleted)
				}
			} finally {
				this.noteOperation = null
			}
		},

		cancelCreate() {
			if (!this.creating) {
				this.resetComposer()
			}
		},

		resetComposer() {
			this.draftTitle = ''
			this.draftContent = ''
			this.composerOpen = false
		},

		async create() {
			if (this.creating || (!this.draftTitle.trim() && !this.draftContent.trim())) {
				return
			}
			this.creating = true
			try {
				await createNote(this.category, this.draftTitle.trim(), this.draftContent)
				this.resetComposer()
				this.search = ''
			} catch {
				// The service reports the error.
			} finally {
				this.creating = false
			}
		},
	},
}
</script>

<style scoped>
.notes-board {
	padding: clamp(12px, 2vw, 28px);
	min-width: 0;
	width: 100%;
	height: 100%;
	box-sizing: border-box;
	overflow-y: auto;
}

.notes-board__toolbar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 16px;
	padding-block-end: 20px;
	border-block-end: 1px solid var(--color-border);
}

.notes-board__toolbar h2 small {
	font-size: .65em;
	color: var(--color-text-maxcontrast);
}

.notes-board__toolbar h2 {
	margin: 0;
	margin-inline-end: auto;
}

.notes-board__toolbar :deep(.textfield) {
	flex: 1 1 240px;
	max-width: 420px;
}

.notes-board__selection {
	display: flex;
	align-items: center;
	gap: 12px;
	flex-wrap: wrap;
	position: sticky;
	top: 0;
	z-index: 3;
	padding: 8px 12px;
	background: var(--color-main-background);
	border-block-end: 1px solid var(--color-border);
}

.notes-board__composer {
	margin-block-start: 20px;
	max-width: 720px;
	display: grid;
	gap: 8px;
	border: 1px solid var(--color-border);
	padding: 16px;
	border-radius: var(--border-radius-large);
}

.notes-board__composer textarea {
	box-sizing: border-box;
	width: 100%;
	resize: vertical;
}

.notes-board__composer-actions {
	display: flex;
	flex-wrap: wrap;
	justify-content: flex-end;
	gap: 8px;
}

.notes-board__section {
	margin-block-start: 28px;
}

.notes-board__section h3 {
	margin-block-end: 12px;
}

.notes-board__count {
	color: var(--color-text-maxcontrast);
	font-size: .85em;
	font-weight: normal;
	margin-inline-start: 6px;
}

.notes-board__grid {
	display: grid;
	--board-min-card-width: 240px;
	grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--board-min-card-width)), 1fr));
	grid-auto-flow: row;
	align-items: start;
	gap: 12px;
	margin-block-end: 16px;
}

.notes-board__grid[data-masonry] {
	display: block;
	position: relative;
	height: var(--board-height);
}

.notes-board__grid[data-masonry] > .notes-board__item {
	position: absolute;
	inset-block-start: var(--board-top, 0px);
	inset-inline-start: var(--board-start, 0px);
	width: var(--board-card-width);
}

.notes-board__sentinel {
	height: 1px;
}

.notes-board__hint {
	color: var(--color-text-maxcontrast);
}

.notes-board__item {
	min-width: 0;
	border-radius: var(--border-radius-large);
}

.notes-board__item--dragging {
	opacity: .55;
	outline: 2px dashed var(--color-primary-element);
}

.notes-board__move {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: flex-end;
	gap: 4px;
}

.notes-board__handle {
	cursor: grab;
	font-size: 24px;
	padding: 8px;
	touch-action: none;
	user-select: none;
}

.notes-board__handle--disabled {
	cursor: default;
	opacity: .45;
}

.notes-board__handle:active {
	cursor: grabbing;
}

.notes-board__empty {
	padding-block: 36px;
	color: var(--color-text-maxcontrast);
}
</style>
