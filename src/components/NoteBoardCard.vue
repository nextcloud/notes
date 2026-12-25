<!--
  - SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<article ref="card"
		class="board-card"
		:class="{ 'board-card--favorite': note.favorite, 'board-card--colored': tint, 'board-card--selected': selected, 'board-card--draggable': dragEnabled }"
		:style="tint ? { '--board-tint': tint } : {}"
		@mousedown="armDrag"
		@mouseup="disarmDrag"
		@dragstart="startDrag"
		@dragend="endDrag"
	>
		<header class="board-card__header">
			<button v-if="selecting || interactionDisabled"
				type="button"
				class="board-card__title board-card__title-button"
				:disabled="interactionDisabled || (!selectable && !selected)"
				@click="$emit('select')"
			>
				{{ note.title }}
			</button>
			<RouterLink v-else
				ref="titleLink"
				draggable="false"
				class="board-card__title"
				:to="noteRoute"
				@click.capture="preventSelectedTextNavigation"
			>
				{{ note.title }}
			</RouterLink>
			<div class="board-card__actions">
				<input v-if="selecting"
					type="checkbox"
					class="board-card__select"
					:aria-label="t('notes', 'Select {title}', { title: note.title })"
					:checked="selected"
					:disabled="interactionDisabled || (!selectable && !selected)"
					@change="$emit('select')"
				>
				<BoardColorPicker v-else
					:value="color"
					:disabled="colorDisabled || note.readonly || interactionDisabled"
					:label="t('notes', 'Color for {title}', { title: note.title })"
					@change="$emit('color', $event)"
				/>
				<NcButton v-if="!selecting"
					variant="tertiary"
					:aria-label="favoriteLabel"
					:title="favoriteLabel"
					:disabled="favoritePending?.saving || interactionDisabled"
					:aria-pressed="displayFavorite"
					@click="toggleFavorite"
				>
					<template #icon>
						<StarIcon v-if="displayFavorite" :size="20" />
						<StarOutlineIcon v-else :size="20" />
					</template>
				</NcButton>
			</div>
		</header>
		<div v-if="note.error || failed" class="board-card__status">
			{{ t('notes', 'Could not load note preview') }}
			<NcButton @click="load">
				{{ t('notes', 'Retry') }}
			</NcButton>
		</div>
		<div v-else-if="!ready" class="board-card__status">
			{{ t('notes', 'Loading …') }}
		</div>
		<div v-else class="board-card__body" @click="openPreview">
			<div class="board-card__preview">
				<div :ref="observePreview" class="board-card__preview-content">
					<template v-for="row in preview.rows" :key="row.index">
						<label v-if="row.type === 'task'" class="board-card__task" @click.stop="preventSelectedTextNavigation">
							<input type="checkbox"
								:checked="row.checked"
								:disabled="!canEdit"
								@change="toggleTask(row, $event)"
							>
							<span :class="{ 'board-card__checked': row.checked }">{{ row.text }}</span>
						</label>
						<img v-else-if="row.type === 'image'"
							:src="imageUrl(row.path)"
							:alt="row.text"
							loading="lazy"
							draggable="false"
						>
						<p v-else>
							{{ row.text }}
						</p>
					</template>
				</div>
			</div>
			<p v-if="preview.truncated || previewOverflow" class="board-card__ellipsis" :aria-label="t('notes', 'Preview truncated')">
				...
			</p>
		</div>
		<footer class="board-card__footer">
			<BoardCategoryPicker compact
				:value="note.category"
				:label="t('notes', 'Change category of {title}', { title: note.title })"
				:disabled="!selectable || selecting || interactionDisabled || colorDisabled"
				@change="$emit('category', $event)"
			/>
			<NoteCreationDate :note="note" />
			<NcButton v-if="!selecting && note.deletable && !note.readonly"
				variant="tertiary"
				size="small"
				:disabled="!canDelete || colorDisabled || interactionDisabled"
				:aria-label="t('notes', 'Delete note {title}', { title: note.title })"
				:title="t('notes', 'Delete note')"
				@click="$emit('delete')"
			>
				<template #icon>
					<DeleteOutlineIcon :size="20" />
				</template>
			</NcButton>
		</footer>
		<RouterLink v-if="!selecting && !interactionDisabled && (note.conflict || note.saveError)" :to="noteRoute" class="board-card__status">
			{{ t('notes', 'Open note to resolve the save error') }}
		</RouterLink>
	</article>
</template>

<script>
import { generateUrl } from '@nextcloud/router'
import NcButton from '@nextcloud/vue/components/NcButton'
import DeleteOutlineIcon from 'vue-material-design-icons/DeleteOutline.vue'
import StarIcon from 'vue-material-design-icons/Star.vue'
import StarOutlineIcon from 'vue-material-design-icons/StarOutline.vue'
import BoardCategoryPicker from './BoardCategoryPicker.vue'
import BoardColorPicker from './BoardColorPicker.vue'
import NoteCreationDate from './NoteCreationDate.vue'
import { canDeleteBoardNote, canMoveBoardNote } from '../BoardCategories.js'
import { editDocument, visibleBody } from '../BoardMetadata.js'
import { canDragCardSurface, SYNCED_BOARD_COLORS } from '../BoardPreferences.js'
import { boundedPreview, togglePreviewTask } from '../BoardPreview.js'
import { fetchNote, queueCommand, toggleBoardFavorite } from '../NotesService.js'
import store from '../store.js'

export default {
	name: 'NoteBoardCard',
	components: { BoardCategoryPicker, BoardColorPicker, DeleteOutlineIcon, NcButton, NoteCreationDate, StarIcon, StarOutlineIcon },
	props: {
		note: { type: Object, required: true },
		color: { type: String, default: '' },
		colorDisabled: { type: Boolean, default: false },
		selecting: { type: Boolean, default: false },
		selected: { type: Boolean, default: false },
		interactionDisabled: { type: Boolean, default: false },
		dragEnabled: { type: Boolean, default: false },
	},

	emits: ['color', 'category', 'delete', 'select', 'dragstart', 'dragend'],
	data() {
		return { ready: false, failed: false, loading: false, observer: null, previewResizeObserver: null, previewElement: null, previewOverflow: false }
	},

	computed: {
		noteRoute() {
			return { name: 'board-note', params: { noteId: String(this.note.id) } }
		},

		tint() {
			return SYNCED_BOARD_COLORS[this.color] || null
		},

		favoritePending() {
			return store.notes.favoritePending[this.note.id]
		},

		displayFavorite() {
			return this.favoritePending?.favorite ?? this.note.favorite
		},

		preview() {
			return boundedPreview(visibleBody(this.note.content))
		},

		selectable() {
			return canMoveBoardNote(this.note) && !this.favoritePending
		},

		canEdit() {
			return !this.selecting && !this.interactionDisabled && this.ready && !!this.note.etag && !!this.note.reference && !this.loading && canMoveBoardNote(this.note)
		},

		canDelete() {
			return this.ready && !this.loading && canDeleteBoardNote(this.note) && !this.favoritePending
		},

		favoriteLabel() {
			return this.displayFavorite ? t('notes', 'Remove from favorites') : t('notes', 'Add to favorites')
		},
	},

	watch: {
		'note.modified': function() {
			if (this.ready && !this.note.unsaved) {
				this.load()
			}
		},
	},

	mounted() {
		this.observer = new IntersectionObserver((entries) => {
			if (entries.some((entry) => entry.isIntersecting)) {
				this.observer.disconnect()
				this.load()
			}
		}, { rootMargin: '200px' })
		this.observer.observe(this.$refs.card)
	},

	beforeUnmount() {
		this.observer?.disconnect()
		this.previewResizeObserver?.disconnect()
	},

	methods: {
		armDrag(event) {
			// A permanently draggable ancestor prevents normal browser text selection.
			// Arm the native drag only for this press on an explicit empty surface.
			event.currentTarget.draggable = this.dragEnabled && event.button === 0 && canDragCardSurface(event.target)
		},

		disarmDrag(event) {
			event.currentTarget.draggable = false
		},

		startDrag(event) {
			if (event.target !== event.currentTarget) {
				return
			}
			if (!this.dragEnabled || !event.currentTarget.draggable) {
				event.preventDefault()
				return
			}
			this.$emit('dragstart', event)
		},

		endDrag(event) {
			if (event.target === event.currentTarget) {
				this.disarmDrag(event)
				this.$emit('dragend')
			}
		},

		preventSelectedTextNavigation(event) {
			if (window.getSelection()?.isCollapsed === false) {
				event.preventDefault()
				event.stopPropagation()
			}
		},

		openPreview() {
			if (this.interactionDisabled || window.getSelection()?.isCollapsed === false) {
				return
			}
			if (this.selecting) {
				this.$emit('select')
				return
			}
			this.$refs.titleLink?.$el.focus({ preventScroll: true })
			this.$router.push(this.noteRoute)
		},

		observePreview(element) {
			if (element === this.previewElement) {
				return
			}
			this.previewResizeObserver?.disconnect()
			this.previewElement = element
			if (!element) {
				this.previewOverflow = false
				return
			}
			// Observe both the capped viewport and its natural content height (line wraps, images).
			if (typeof ResizeObserver !== 'undefined') {
				this.previewResizeObserver = new ResizeObserver(this.measurePreview)
				this.previewResizeObserver.observe(element)
				this.previewResizeObserver.observe(element.parentElement)
			}
			this.$nextTick(this.measurePreview)
		},

		measurePreview() {
			const viewport = this.previewElement?.parentElement
			this.previewOverflow = !!viewport && viewport.scrollHeight > viewport.clientHeight
		},

		async load() {
			if (this.loading) {
				return
			}
			if (this.note.unsaved || (typeof this.note.content === 'string' && this.note.reference && !this.note.error && !this.failed)) {
				this.ready = typeof this.note.content === 'string'
				return
			}
			this.loading = true
			this.failed = false
			try {
				const result = await fetchNote(this.note.id, false)
				this.ready = typeof result?.content === 'string' && !result.error
				this.failed = !this.ready
			} catch {
				this.failed = true
			} finally {
				this.loading = false
			}
		},

		imageUrl(path) {
			return generateUrl('apps/notes/notes/{id}/attachment?path={path}', { id: this.note.id, path })
		},

		toggleFavorite() {
			toggleBoardFavorite(this.note.id)
		},

		toggleTask(row, event) {
			const content = this.canEdit ? togglePreviewTask(visibleBody(this.note.content), row, event.target.checked) : null
			if (content === null) {
				event.target.checked = row.checked
				return
			}
			store.notes.setNoteAttribute({ noteId: this.note.id, attribute: 'content', value: editDocument(this.note.content, content, this.note) })
			store.notes.setNoteAttribute({ noteId: this.note.id, attribute: 'unsaved', value: true })
			queueCommand(this.note.id, 'content')
		},
	},
}
</script>

<style scoped>
.board-card {
	border: 1px solid var(--color-border);
	border-radius: var(--border-radius-large);
	background: var(--color-main-background);
	padding: 12px;
	min-width: 0;
	display: flex;
	flex-direction: column;
	gap: 6px;
}

.board-card--colored {
	background: var(--board-tint);
}

.board-card--favorite {
	border-inline-start: 4px solid var(--color-primary-element);
}

.board-card--selected {
	outline: 2px solid var(--color-primary-element);
	outline-offset: 1px;
}

.board-card--draggable,
.board-card--draggable .board-card__body {
	cursor: grab;
}

.board-card__preview-content p,
.board-card__task span,
.board-card__footer time,
.board-card__footer > span {
	cursor: text;
	user-select: text;
}

.board-card__title {
	user-select: text;
}

.board-card__title-button {
	background: transparent;
	border: 0;
	text-align: start;
	padding-inline: 0;
	cursor: pointer;
}

.board-card__select {
	margin: 10px 4px;
	min-width: 20px;
	min-height: 20px;
	cursor: pointer;
}

.board-card__header {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 8px;
}

.board-card__actions {
	display: flex;
	align-items: center;
	flex-shrink: 0;
	gap: 2px;
}

.board-card__title {
	font-size: 1.05rem;
	font-weight: 600;
	line-height: 1.4;
	padding-block-start: 8px;
	overflow-wrap: anywhere;
	color: var(--color-main-text);
}

.board-card__title:hover {
	text-decoration: underline;
}

.board-card__body {
	cursor: pointer;
}

.board-card__preview {
	overflow-wrap: anywhere;
	overflow: hidden;
	max-height: 19rem;
	line-height: 1.5;
}

.board-card__preview p {
	margin: 0 0 2px;
	white-space: pre-wrap;
}

.board-card__preview img {
	display: block;
	max-width: 100%;
	max-height: 200px;
	object-fit: contain;
	border-radius: var(--border-radius);
	margin-block: 8px;
}

.board-card__task {
	display: flex;
	align-items: flex-start;
	gap: 8px;
	padding-block: 3px;
}

.board-card__task input {
	flex-shrink: 0;
	margin: 3px 0 0;
}

.board-card__ellipsis {
	margin: 4px 0 0;
	padding-inline-start: 2px;
	line-height: 1.2;
	color: var(--color-text-maxcontrast);
}

.board-card__checked {
	text-decoration: line-through;
	color: var(--color-text-maxcontrast);
}

.board-card__footer {
	display: flex;
	flex-wrap: wrap;
	justify-content: space-between;
	gap: 6px;
	align-items: center;
	font-size: 0.85rem;
	color: var(--color-text-maxcontrast);
	margin-block-start: auto;
}

.board-card__status {
	color: var(--color-text-maxcontrast);
}
</style>
