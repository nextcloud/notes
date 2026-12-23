/**
 * SPDX-FileCopyrightText: 2019 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { generateUrl } from '@nextcloud/router'
import { createRouter, createWebHistory } from 'vue-router'
import BoardNoteDialog from './components/BoardNoteDialog.vue'
import Loading from './components/Loading.vue'
import NotesBoard from './components/NotesBoard.vue'
import NotesView from './components/NotesView.vue'
import Welcome from './components/Welcome.vue'

export default createRouter({
	history: createWebHistory(generateUrl('apps/notes')),
	linkActiveClass: 'active',
	routes: [
		{
			path: '/',
			name: 'loading',
			component: Loading,
		},
		{
			path: '/welcome',
			name: 'welcome',
			component: Welcome,
		},
		{
			path: '/board',
			name: 'board',
			component: NotesBoard,
			children: [
				{
					path: 'note/:noteId',
					name: 'board-note',
					component: BoardNoteDialog,
					props: true,
				},
			],
		},
		{
			path: '/note/:noteId',
			name: 'note',
			components: {
				default: NotesView,
			},
			props: {
				default: true,
			},
		},
	],
})
