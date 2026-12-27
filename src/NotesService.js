/**
 * SPDX-FileCopyrightText: 2019 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import axios from '@nextcloud/axios'
import { showConfirmation, showError } from '@nextcloud/dialogs'
import { generateUrl } from '@nextcloud/router'
import { canDeleteBoardNote, canMoveBoardNote, validBoardCategory } from './BoardCategories.js'
import { applyMetadata, colorChange, conflictCopyDocument, createDocument, instant, mergeConcurrentDocuments, mergeDocuments, needsDocumentDownload, readDocument, visibleBody } from './BoardMetadata.js'
import { validBoardColor } from './BoardPreferences.js'
import logger from './Logger.js'
import store from './store.js'
import { copyNote, hasPendingNoteChanges } from './Util.js'

function url(url) {
	url = `apps/notes${url}`
	return generateUrl(url)
}

function noteUrl(id, trackView = true) {
	return url('/notes/' + id + (trackView ? '' : '?trackView=0'))
}

function handleSyncError(message, err = null) {
	if (err?.response) {
		const statusCode = err.response?.status
		switch (statusCode) {
			case 404:
				showError(message + ' ' + t('notes', 'Note not found.'))
				break
			case 423:
				showError(message + ' ' + t('notes', 'Note is locked.'))
				break
			case 507:
				showError(message + ' ' + t('notes', 'Insufficient storage.'))
				break
			default:
				showError(message + ' HTTP ' + statusCode + ' (' + err.response.data?.errorType + ')')
		}
	} else {
		showError(message + ' ' + t('notes', 'See JavaScript console and server log for details.'))
	}
}

export function setSettings(settings) {
	return axios
		.put(url('/settings'), settings)
		.then((response) => {
			const settings = response.data
			store.app.setSettings(settings)
			return settings
		})
		.catch((err) => {
			logger.error('Updating settings has failed', { error: err })
			handleSyncError(t('notes', 'Updating settings has failed.'), err)
			throw err
		})
}

export function deleteEditorMode() {
	return axios
		.post(url('/settings/migrate'))
		.catch((err) => {
			logger.error('Deleting editor mode setting has failed', { error: err })
			throw err
		})
}

export function getDashboardData() {
	return axios
		.get(url('/notes/dashboard'))
		.then((response) => {
			return response.data
		})
		.catch((err) => {
			logger.error('Fetching notes for dashboard has failed', { error: err })
			handleSyncError(t('notes', 'Fetching notes for dashboard has failed.'), err)
			throw err
		})
}

export function fetchNotes() {
	const lastETag = store.sync.etag
	const lastModified = store.sync.lastModified
	const headers = {}
	if (lastETag) {
		headers['If-None-Match'] = lastETag
	}
	return axios
		.get(
			url('/notes' + (lastModified ? '?pruneBefore=' + lastModified : '')),
			{ headers },
		)
		.then((response) => {
			store.app.setSettings(response.data.settings)
			if (response.data.categories) {
				store.notes.setCategories(response.data.categories)
			}
			if (response.data.noteIds && response.data.notesData) {
				store.notes.updateNotes({ noteIds: response.data.noteIds, notes: response.data.notesData })
			}
			if (response.data.errorMessage) {
				showError(t('notes', 'Error from Nextcloud server: {msg}', { msg: response.data.errorMessage }))
			} else {
				store.sync.setSyncETag(response.headers.etag)
				store.sync.setSyncLastModified(response.headers['last-modified'])
			}
			return response.data
		})
		.catch((err) => {
			if (err?.response?.status === 304) {
				store.sync.setSyncLastModified(err.response.headers['last-modified'])
				return null
			} else {
				logger.error('Fetching notes has failed', { error: err })
				handleSyncError(t('notes', 'Fetching notes has failed.'), err)
				throw err
			}
		})
}

export function fetchNote(noteId, trackView = true) {
	return axios
		.get(noteUrl(noteId, trackView))
		.then((response) => {
			const localNote = store.notes.getNote(parseInt(noteId))
			// only overwrite if there are no unsaved changes
			if (!hasPendingNoteChanges(localNote)) {
				_updateLocalNote(response.data)
			}
			return response.data
		})
		.catch((err) => {
			if (err?.response?.status === 404) {
				throw err
			} else {
				logger.error('Fetching note has failed', { noteId, error: err })
				const msg = t('notes', 'Fetching note {id} has failed.', { id: noteId })
				store.notes.setNoteAttribute({ noteId, attribute: 'error', value: true })
				store.notes.setNoteAttribute({ noteId, attribute: 'errorType', value: msg })
				return store.notes.getNote(noteId)
			}
		})
}

export function refreshNote(noteId, lastETag) {
	const headers = {}
	if (lastETag) {
		headers['If-None-Match'] = lastETag
	}
	const note = store.notes.getNote(noteId)
	const oldContent = note.content
	return axios
		.get(
			url('/notes/' + noteId),
			{ headers },
		)
		.then((response) => {
			if (note.conflict) {
				store.notes.setNoteAttribute({ noteId, attribute: 'conflict', value: response.data })
				return response.headers.etag
			}
			const currentContent = store.notes.getNote(noteId).content
			store.notes.setNoteAttribute({ noteId, attribute: 'internalPath', value: response.data.internalPath })
			// only update if local content has not changed
			if (oldContent === currentContent && !hasPendingNoteChanges(note)) {
				_updateLocalNote(response.data)
				return response.headers.etag
			}
			return null
		})
		.catch((err) => {
			if (err?.response?.status === 304 || note.deleting) {
				// ignore error if note is deleting or not changed
				return null
			} else if (err?.code === 'ECONNABORTED') {
				// ignore cancelled request
				logger.debug('Refresh Note request was cancelled.')
				return null
			} else {
				logger.error('Refreshing note has failed', { noteId, error: err })
				handleSyncError(t('notes', 'Refreshing note {id} has failed.', { id: noteId }), err)
			}
			return null
		})
}

export function setTitle(noteId, title) {
	return axios
		.put(url('/notes/' + noteId + '/title'), { title })
		.then((response) => {
			store.notes.setNoteAttribute({ noteId, attribute: 'title', value: response.data.title })
			// need to update the internal path as well since sharing sidebar uses it
			store.notes.setNoteAttribute({ noteId, attribute: 'internalPath', value: response.data?.internalPath })
			return stampNoteModification(noteId)
		})
		.catch((err) => {
			logger.error('Renaming note has failed', { noteId, error: err })
			handleSyncError(t('notes', 'Renaming note {id} has failed.', { id: noteId }), err)
			throw err
		})
}

export function createNote(category, title, content) {
	return axios
		.post(url('/notes'), {
			category: category || '',
			content: createDocument(content || ''),
			title: title || '',
		})
		.then((response) => {
			_updateLocalNote(response.data)
			return response.data
		})
		.catch((err) => {
			logger.error('Creating new note has failed', { error: err })
			handleSyncError(t('notes', 'Creating new note has failed.'), err)
			throw err
		})
}

function _updateLocalNote(note, reference) {
	const cachedCreation = store.notes.getNote(note.id)?.created
	if (note.created === undefined && cachedCreation !== undefined) {
		note = { ...note, created: cachedCreation }
	}
	if (reference === undefined) {
		reference = copyNote(note, {})
	}
	store.notes.updateNote(note)
	store.notes.setNoteAttribute({ noteId: note.id, attribute: 'reference', value: reference })
}

// Use the latest server document; retry once if a concurrent writer changes the ETag.
async function writeBoardDocument(id, transform) {
	for (let attempt = 0; attempt < 2; attempt++) {
		const local = store.notes.getNote(id)
		if (!canMoveBoardNote(local)) {
			throw new Error('Note has unsaved changes')
		}
		const { data: remote } = await axios.get(noteUrl(id, false))
		if (remote.readonly || remote.error || !remote.etag || typeof remote.content !== 'string') {
			throw new Error('Note cannot be changed')
		}
		if (!canMoveBoardNote(store.notes.getNote(id))) {
			throw new Error('Note has unsaved changes')
		}
		const content = transform({ ...remote, created: local.created ?? remote.created })
		if (content === null) {
			throw new Error('Unsupported metadata')
		}
		if (content === remote.content) {
			if (store.notes.getNote(id) && !hasPendingNoteChanges(store.notes.getNote(id))) {
				_updateLocalNote(remote)
			}
			return remote
		}
		try {
			const { data } = await axios.put(url('/notes/' + id), { content, preserveModified: true }, { headers: { 'If-Match': '"' + remote.etag + '"' } })
			if (data.content !== content) {
				throw new Error('Server did not retain the metadata')
			}
			if (store.notes.getNote(id) && !hasPendingNoteChanges(store.notes.getNote(id))) {
				_updateLocalNote(data)
			}
			return data
		} catch (error) {
			if (attempt === 0 && error.response?.status === 412) {
				continue
			}
			throw error
		}
	}
	throw new Error('Concurrent metadata update')
}

export async function setBoardColor(id, color) {
	if (!validBoardColor(color)) {
		throw new Error('Invalid board color')
	}
	return writeBoardDocument(id, (remote) => {
		if (!readDocument(remote.content)) {
			return null
		}
		const fields = colorChange(remote, color)
		return fields ? applyMetadata(remote.content, remote, fields) : remote.content
	})
}

/**
 * Apply a color independently to each selected note using the current server ETag.
 *
 * @param {number[]} ids - Selected note IDs.
 * @param {string} color - Board color, or an empty string for the default.
 */
export async function setBoardColors(ids, color) {
	const updated = []
	const failed = []
	const validColor = validBoardColor(color)
	for (const id of new Set(ids)) {
		if (!validColor || !canMoveBoardNote(store.notes.getNote(id)) || store.notes.favoritePending[id]) {
			failed.push(id)
			continue
		}
		try {
			await setBoardColor(id, color)
			updated.push(id)
		} catch {
			failed.push(id)
		}
	}
	return { updated, failed }
}

export function saveBoardMetadata(id, fields = {}) {
	return writeBoardDocument(id, (remote) => {
		const candidate = applyMetadata(remote.content, remote, fields)
		if (candidate === null) {
			return null
		}
		return mergeDocuments(candidate, remote.content, readDocument(remote.content, remote).body, remote)
	})
}

async function stampNoteModification(noteId) {
	const note = store.notes.getNote(noteId)
	if (!note || note.unsaved || note.readonly) {
		return
	}
	try {
		await saveBoardMetadata(noteId, { 'modified-at': instant(Date.now()) })
	} catch (error) {
		logger.warn('Could not update note modification metadata', { noteId, error })
	}
}

export async function loadBoardDocuments() {
	// The native list is timestamp-pruned. A full, body-less index detects
	// metadata-only changes even if the native modification date stayed the same.
	const { data: index } = await axios.get(url('/api/v1/notes?exclude=content'))
	if (!Array.isArray(index) || index.some((note) => !Number.isSafeInteger(note.id) || note.id <= 0 || note.error)
		|| new Set(index.map((note) => note.id)).size !== index.length) { throw new Error('Invalid board index') }
	const indexIds = new Set(index.map((note) => note.id))
	for (const note of [...store.notes.notes]) {
		if (!indexIds.has(note.id) && !hasPendingNoteChanges(note) && !store.notes.favoritePending[note.id]) {
			store.notes.removeNote(note.id)
		}
	}
	const ids = index.filter((summary) => needsDocumentDownload(summary, store.notes.getNote(summary.id))).map((note) => note.id)
	// Limit concurrent requests instead of launching one request per card at once.
	for (let offset = 0; offset < ids.length; offset += 8) {
		await Promise.all(ids.slice(offset, offset + 8).map((id) => fetchNote(id, false)))
	}
	// A creation date in the index does not require another body download.
	for (const summary of index) {
		const note = store.notes.getNote(summary.id)
		if (note && note.created !== summary.created && Number.isSafeInteger(summary.created) && summary.created > 0) {
			store.notes.setNoteAttribute({ noteId: summary.id, attribute: 'created', value: summary.created })
		}
	}
	if (store.notes.notes.some((note) => !note.deleting && (typeof note.content !== 'string' || note.error))) {
		throw new Error('Could not load entire board')
	}
}

function _updateNote(note) {
	const requestOptions = { headers: { 'If-Match': '"' + note.etag + '"' } }
	return axios
		.put(url('/notes/' + note.id), { content: note.content }, requestOptions)
		.then((response) => {
			note.saveError = false
			store.notes.setNoteAttribute({ noteId: note.id, attribute: 'conflict', value: undefined })
			const updated = response.data
			if (updated.content === note.content) {
				// everything is fine
				// => update note with remote data
				_updateLocalNote({ ...updated, unsaved: false })
			} else {
				// content has changed locally in the meanwhile
				// => merge note, but exclude content
				_updateLocalNote(
					copyNote(updated, note, ['content']),
					copyNote(updated, {}),
				)
			}
		})
		.catch((err) => {
			if (err?.response?.status === 412) {
				// ETag does not match, try to merge changes
				note.saveError = false
				store.notes.setNoteAttribute({ noteId: note.id, attribute: 'conflict', value: undefined })
				const reference = note.reference
				const remote = err.response.data
				if (remote.content === note.content) {
					// content is already up-to-date
					// => update note with remote data
					_updateLocalNote({ ...remote, unsaved: false })
				} else {
					const merged = mergeConcurrentDocuments(note.content, remote.content, reference?.content, remote)
					if (merged !== null) {
						_updateLocalNote(copyNote(remote, { ...note, content: merged }, ['content']), copyNote(remote, {}))
						queueCommand(note.id, 'content')
					} else {
						logger.info('Note update conflict. Manual resolution required.', { noteId: note.id })
						store.notes.setNoteAttribute({ noteId: note.id, attribute: 'conflict', value: remote })
					}
				}
			} else {
				store.notes.setNoteAttribute({ noteId: note.id, attribute: 'saveError', value: true })
				logger.error('Saving note has failed', { noteId: note.id, error: err })
				handleSyncError(t('notes', 'Saving note {id} has failed.', { id: note.id }), err)
			}
		})
}

export function conflictSolutionLocal(note) {
	note.etag = note.conflict.etag
	note.content = mergeDocuments(note.content, note.conflict.content, visibleBody(note.content), note.conflict) ?? note.content
	_updateLocalNote(
		copyNote(note.conflict, note, ['content']),
		copyNote(note.conflict, {}),
	)
	store.notes.setNoteAttribute({ noteId: note.id, attribute: 'conflict', value: undefined })
	queueCommand(note.id, 'content')
}

export async function conflictSolutionKeepBoth(note) {
	if (!note.conflict) {
		return
	}
	const title = note.title + ' (' + t('notes', 'Conflict copy') + ')'
	await createNote(note.category, title, conflictCopyDocument(note.content))
	// The conflicting server note was not modified; refresh it only after the copy succeeded.
	conflictSolutionRemote(note)
	await fetchNote(note.id)
}

export function conflictSolutionRemote(note) {
	_updateLocalNote({ ...note.conflict, unsaved: false })
	store.notes.setNoteAttribute({ noteId: note.id, attribute: 'conflict', value: undefined })
}

export function autotitleNote(noteId) {
	return axios
		.put(url('/notes/' + noteId + '/autotitle'))
		.then((response) => {
			store.notes.setNoteAttribute({ noteId, attribute: 'title', value: response.data })
			refreshNote(noteId)
		})
		.catch((err) => {
			logger.error('Updating title for note has failed', { noteId, error: err })
			handleSyncError(t('notes', 'Updating title for note {id} has failed.', { id: noteId }), err)
		})
}

export function undoDeleteNote(note) {
	return axios
		.post(url('/notes/undo'), note)
		.then((response) => {
			_updateLocalNote(response.data)
			return response.data
		})
		.catch((err) => {
			logger.error('Undo delete has failed for note', { title: note.title, error: err })
			handleSyncError(t('notes', 'Undo delete has failed for note {title}.', { title: note.title }), err)
			throw err
		})
}

export async function deleteNote(noteId, onDeleted) {
	store.notes.setNoteAttribute({ noteId, attribute: 'deleting', value: 'deleting' })
	try {
		await axios.delete(url('/notes/' + noteId))
	} catch (err) {
		logger.error('Deleting note has failed', { noteId, error: err })
		handleSyncError(t('notes', 'Deleting note {id} has failed.', { id: noteId }), err)
		store.notes.setNoteAttribute({ noteId, attribute: 'deleting', value: false })
		return false
	}
	// Notify the view while the deleted note's component is still mounted.
	try {
		onDeleted?.()
	} finally {
		store.notes.removeNote(noteId)
	}
	return true
}

export async function confirmAndDeleteBoardNote(noteId, onDeleted) {
	const note = store.notes.getNote(noteId)
	if (!canDeleteBoardNote(note) || store.notes.favoritePending[noteId]) {
		return null
	}
	let confirmed
	try {
		confirmed = await showConfirmation({
			name: t('notes', 'Delete note'),
			text: t('notes', 'Delete note "{title}"?', { title: note.title }, undefined, { escape: false }),
			labelConfirm: t('notes', 'Delete'),
			labelReject: t('notes', 'Cancel'),
			severity: 'warning',
		})
	} catch {
		return null
	}
	if (!confirmed) {
		return null
	}

	let remote
	try {
		remote = await fetchNote(noteId, false)
		if (!canDeleteBoardNote(remote) || !canDeleteBoardNote(store.notes.getNote(noteId))
			|| store.notes.favoritePending[noteId] || typeof remote.content !== 'string') {
			throw new Error('Note cannot be deleted')
		}
	} catch (error) {
		logger.error('Error during preparing note for deletion', { error })
		showError(t('notes', 'Error during preparing note for deletion.'))
		return null
	}

	return await deleteNote(noteId, () => onDeleted?.(remote)) ? remote : null
}

const favoriteTimers = new Map()

// Keep section membership stable during the reversible two-second window.
export function toggleBoardFavorite(id) {
	const note = store.notes.getNote(id)
	if (!note) {
		return
	}
	const pending = store.notes.favoritePending[id]
	if (pending?.saving) {
		return
	}
	if (pending) {
		clearTimeout(favoriteTimers.get(id))
		favoriteTimers.delete(id)
		delete store.notes.favoritePending[id]
		return
	}
	const favorite = !note.favorite
	store.notes.favoritePending[id] = { favorite, saving: false }
	favoriteTimers.set(id, setTimeout(async () => {
		favoriteTimers.delete(id)
		store.notes.favoritePending[id] = { favorite, saving: true }
		try {
			await setFavorite(id, favorite)
		} catch {
			// setFavorite reports the error.
		} finally {
			delete store.notes.favoritePending[id]
		}
	}, 2000))
}

export function setFavorite(noteId, favorite) {
	return axios
		.put(url('/notes/' + noteId + '/favorite'), { favorite })
		.then((response) => {
			store.notes.setNoteAttribute({ noteId, attribute: 'favorite', value: response.data })
		})
		.catch((err) => {
			logger.error('Toggling favorite for note has failed', { noteId, error: err })
			handleSyncError(t('notes', 'Toggling favorite for note {id} has failed.', { id: noteId }), err)
			throw err
		})
}

export function setCategory(noteId, category) {
	return axios
		.put(url('/notes/' + noteId + '/category'), { category })
		.then((response) => {
			const realCategory = response.data
			if (category !== realCategory) {
				handleSyncError(t('notes', 'Updating the note\'s category has failed. Is the target directory writable?'))
			}
			store.notes.setNoteAttribute({ noteId, attribute: 'category', value: realCategory })
			// the endpoint answers with the category alone, but the file moves with
			// it, so the new path has to come from a refetch, whose own failure
			// fetchNote() has already reported
			return fetchNote(noteId, false).then(() => stampNoteModification(noteId)).catch(() => {}).then(() => realCategory)
		})
		.catch((err) => {
			logger.error('Updating the category for note has failed', { noteId, error: err })
			handleSyncError(t('notes', 'Updating the category for note {id} has failed.', { id: noteId }), err)
			throw err
		})
}

/**
 * Move only the requested notes using the native, permission-checked category endpoint.
 * Independent requests keep partial failures retryable without resending successful moves.
 *
 * @param {number[]} ids - Note IDs selected by the user.
 * @param {string} category - Destination category path.
 */
export async function moveBoardCategories(ids, category) {
	const moved = []
	const failed = []
	for (const id of new Set(ids)) {
		const note = store.notes.getNote(id)
		if (!validBoardCategory(category) || !canMoveBoardNote(note) || store.notes.favoritePending[id]) {
			failed.push(id)
			continue
		}
		try {
			if (note.category !== category && await setCategory(id, category) !== category) {
				failed.push(id)
			} else {
				moved.push(id)
			}
		} catch {
			failed.push(id)
		}
	}
	return { moved, failed }
}

export function renameCategory(oldCategory, newCategory) {
	return axios
		.patch(url('/notes/category'), null, { params: { oldCategory, newCategory } })
		.then((response) => {
			return response.data
		})
		.catch((err) => {
			logger.error('Renaming category has failed', { oldCategory, error: err })
			handleSyncError(t('notes', 'Renaming category "{category}" has failed.', { category: oldCategory }), err)
			throw err
		})
}

export function deleteCategory(category) {
	return axios
		.delete(url('/notes/category'), { params: { category } })
		.then((response) => {
			return response.data
		})
		.catch((err) => {
			logger.error('Deleting category has failed', { category, error: err })
			handleSyncError(t('notes', 'Deleting category "{category}" has failed.', { category }), err)
			throw err
		})
}

export function queueCommand(noteId, type) {
	store.sync.addToQueue({ noteId, type })
	_processQueue()
}

function _processQueue() {
	const queue = Object.values(store.sync.queue)
	if (store.app.isSaving || queue.length === 0) {
		return
	}
	store.app.setSaving(true)
	store.sync.clearQueue()

	async function _executeQueueCommands() {
		for (const cmd of queue) {
			try {
				switch (cmd.type) {
					case 'content':
						await _updateNote(store.notes.notesIds[cmd.noteId])
						break
					case 'autotitle':
						if (!store.notes.getNote(cmd.noteId)?.conflict && !store.notes.getNote(cmd.noteId)?.saveError) {
							await autotitleNote(cmd.noteId)
						}
						break
					default:
						logger.error('Unknown queue command', { type: cmd.type })
				}
			} catch (e) {
				logger.error('Command has failed with error', { error: e })
			}
		}
		store.app.setSaving(false)
		store.app.setManualSave(false)
		_processQueue()
	}
	_executeQueueCommands()
}

export function saveNoteManually(noteId) {
	store.notes.setNoteAttribute({ noteId, attribute: 'saveError', value: false })
	store.app.setManualSave(true)
	queueCommand(noteId, 'content')
}

export function noteExists(noteId) {
	return store.notes.noteExists(noteId)
}

export function getCategories(maxLevel, details) {
	const categories = store.notes.getCategories(maxLevel, details)
	if (maxLevel === 0) {
		return [...new Set([...categories, ...store.notes.categories])]
	} else {
		return categories
	}
}
