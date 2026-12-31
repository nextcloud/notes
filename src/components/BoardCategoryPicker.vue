<!--
  - SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcPopover v-model:shown="open"
		class="board-category-popover"
		popupRole="dialog"
		placement="bottom-start"
	>
		<template #trigger>
			<NcButton variant="tertiary"
				class="board-category-trigger"
				:size="compact ? 'small' : 'normal'"
				:aria-label="label"
				:title="label"
				:disabled="disabled"
			>
				<template #icon>
					<FolderOutlineIcon :size="18" />
				</template>
				<span class="board-category-trigger__label">{{ value === null ? t('notes', 'Change category') : categoryLabel(value) }}</span>
			</NcButton>
		</template>
		<div class="board-category-picker" role="dialog" :aria-label="label">
			<form class="board-category-picker__search" @submit.prevent="chooseInput">
				<NcTextField v-model="query" :label="t('notes', 'Search or create category')" />
				<NcButton v-if="canCreate"
					variant="secondary"
					type="submit"
				>
					{{ t('notes', 'Create category and move') }}
				</NcButton>
			</form>
			<p v-if="query.trim() && !validBoardCategory(query.trim())" role="alert">
				{{ t('notes', 'Invalid category name') }}
			</p>
			<div class="board-category-picker__options">
				<NcButton v-for="category in filtered"
					:key="category"
					variant="tertiary"
					:aria-pressed="value === category"
					:disabled="disabled || !validBoardCategory(category)"
					@click="choose(category)"
				>
					<template #icon>
						<CheckIcon v-if="value === category" :size="18" />
						<FolderOutlineIcon v-else :size="18" />
					</template>
					<span class="board-category-picker__name">{{ categoryLabel(category) }}</span>
				</NcButton>
			</div>
		</div>
	</NcPopover>
</template>

<script>
import NcButton from '@nextcloud/vue/components/NcButton'
import NcPopover from '@nextcloud/vue/components/NcPopover'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import CheckIcon from 'vue-material-design-icons/Check.vue'
import FolderOutlineIcon from 'vue-material-design-icons/FolderOutline.vue'
import { validBoardCategory } from '../BoardCategories.js'
import store from '../store.js'
import { categoryLabel } from '../Util.js'

export default {
	name: 'BoardCategoryPicker',
	components: { NcButton, NcPopover, NcTextField, CheckIcon, FolderOutlineIcon },
	props: {
		value: { type: String, default: null },
		label: { type: String, required: true },
		disabled: { type: Boolean, default: false },
		compact: { type: Boolean, default: false },
	},

	emits: ['change'],
	data() {
		return { open: false, query: '' }
	},

	computed: {
		categories() {
			return ['', ...store.notes.getCategories(0, false)]
		},

		filtered() {
			const query = this.query.trim().toLocaleLowerCase()
			return this.categories.filter((category) => categoryLabel(category).toLocaleLowerCase().includes(query))
		},

		canCreate() {
			const category = this.query.trim()
			return !!category && validBoardCategory(category) && !this.categories.includes(category)
		},
	},

	watch: {
		open(open) {
			if (!open) {
				this.query = ''
			}
		},

		disabled(disabled) {
			if (disabled) {
				this.open = false
			}
		},
	},

	methods: {
		categoryLabel,
		validBoardCategory,
		chooseInput() {
			const category = this.query.trim()
			if (category && validBoardCategory(category)) {
				this.choose(category)
			}
		},

		choose(category) {
			if (this.disabled || !validBoardCategory(category)) {
				return
			}
			this.open = false
			if (category !== this.value) {
				this.$emit('change', category)
			}
		},
	},
}
</script>

<style scoped>
.board-category-popover {
	min-width: 0;
	max-width: 100%;
}

.board-category-trigger {
	min-width: 0;
	max-width: 100%;
}

.board-category-trigger__label {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.board-category-picker {
	width: min(320px, calc(100vw - 32px));
	padding: 10px;
	display: grid;
	gap: 8px;
}

.board-category-picker__search {
	display: grid;
	gap: 8px;
}

.board-category-picker__options {
	display: grid;
	max-height: min(280px, 40vh);
	overflow-y: auto;
}

.board-category-picker__options :deep(.button-vue) {
	justify-content: flex-start;
}

.board-category-picker__name {
	overflow-wrap: anywhere;
	text-align: start;
}
</style>
