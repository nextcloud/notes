<!--
  - SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcPopover v-model:shown="open" popupRole="dialog" placement="bottom">
		<template #trigger>
			<NcButton variant="tertiary"
				:aria-label="label"
				:title="label"
				:disabled="disabled"
			>
				<template #icon>
					<svg width="20"
						height="20"
						viewBox="0 0 24 24"
						fill="currentColor"
						aria-hidden="true"
						focusable="false"
					>
						<path d="M12,3a9,9 0,1 0,0 18h1.5a2,2 0,0 0,1.4 -3.4a0.8,0.8 0,0 1,0.6 -1.4H18a3,3 0,0 0,3 -3.2A9,9 0,0 0,12 3zM7.5,12a1.5,1.5 0,1 1,0 -3a1.5,1.5 0,0 1,0 3zM11,8a1.5,1.5 0,1 1,0 -3a1.5,1.5 0,0 1,0 3zM16,9a1.5,1.5 0,1 1,0 -3a1.5,1.5 0,0 1,0 3zM18,13.5a1.5,1.5 0,1 1,0 -3a1.5,1.5 0,0 1,0 3z" />
					</svg>
				</template>
			</NcButton>
		</template>
		<div class="board-color-picker" role="dialog" :aria-label="label">
			<button v-for="option in options"
				:key="option.value"
				type="button"
				class="board-color-picker__option"
				:aria-label="option.label"
				:title="option.label"
				:aria-pressed="value === option.value"
				:disabled="disabled"
				@click="selectColor(option.value)"
			>
				<span class="board-color-picker__swatch"
					:class="{ 'board-color-picker__swatch--selected': value === option.value }"
					:style="{ '--swatch-color': option.color }"
				>
					<CheckIcon v-if="value === option.value" :size="18" />
					<CancelIcon v-else-if="!option.value" :size="18" />
				</span>
			</button>
		</div>
	</NcPopover>
</template>

<script>
import NcButton from '@nextcloud/vue/components/NcButton'
import NcPopover from '@nextcloud/vue/components/NcPopover'
import CancelIcon from 'vue-material-design-icons/Cancel.vue'
import CheckIcon from 'vue-material-design-icons/Check.vue'
import { SYNCED_BOARD_COLORS } from '../BoardPreferences.js'

export default {
	name: 'BoardColorPicker',
	components: { NcButton, NcPopover, CancelIcon, CheckIcon },
	props: {
		value: { type: String, default: '' },
		label: { type: String, required: true },
		disabled: { type: Boolean, default: false },
	},

	emits: ['change'],
	data() {
		return { open: false }
	},

	computed: {
		options() {
			return [
				{ value: '', label: t('notes', 'Default'), color: 'var(--color-main-background)' },
				{ value: 'sage', label: t('notes', 'Green'), color: SYNCED_BOARD_COLORS.sage },
				{ value: 'sky', label: t('notes', 'Blue'), color: SYNCED_BOARD_COLORS.sky },
				{ value: 'sand', label: t('notes', 'Yellow'), color: SYNCED_BOARD_COLORS.sand },
				{ value: 'rose', label: t('notes', 'Pink'), color: SYNCED_BOARD_COLORS.rose },
				{ value: 'lavender', label: t('notes', 'Purple'), color: SYNCED_BOARD_COLORS.lavender },
				{ value: 'aqua', label: t('notes', 'Teal'), color: SYNCED_BOARD_COLORS.aqua },
			]
		},
	},

	watch: {
		disabled(value) {
			if (value) {
				this.open = false
			}
		},
	},

	methods: {
		selectColor(value) {
			if (this.disabled) {
				return
			}
			this.open = false
			if (value !== this.value) {
				this.$emit('change', value)
			}
		},
	},
}
</script>

<style scoped>
.board-color-picker {
	display: flex;
	align-items: center;
	gap: 2px;
	flex-wrap: wrap;
	padding: 6px;
	max-inline-size: min(340px, calc(100vw - 24px));
}

.board-color-picker__option {
	display: grid;
	place-items: center;
	inline-size: 44px;
	block-size: 44px;
	min-inline-size: 44px;
	border: 0;
	border-radius: 50%;
	padding: 0;
	background: transparent;
	color: var(--color-main-text);
	cursor: pointer;
}

.board-color-picker__option:focus-visible {
	outline: 2px solid var(--color-main-text);
	outline-offset: -2px;
}

.board-color-picker__option:disabled {
	cursor: default;
	opacity: .5;
}

.board-color-picker__swatch {
	display: grid;
	place-items: center;
	inline-size: 32px;
	block-size: 32px;
	border: 1px solid var(--color-border-dark);
	border-radius: 50%;
	background-color: var(--swatch-color);
	color: light-dark(#202722, #f4f2ef);
}

.board-color-picker__option:hover .board-color-picker__swatch,
.board-color-picker__swatch--selected {
	outline: 2px solid var(--color-main-text);
	outline-offset: 2px;
}
</style>
