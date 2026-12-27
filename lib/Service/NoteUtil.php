<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2019 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Notes\Service;

use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\Node;
use OCP\Files\NotFoundException;
use OCP\IDBConnection;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Share\IManager;
use OCP\Share\IShare;

class NoteUtil {
	private const MAX_TITLE_LENGTH = 100;
	public Util $util;
	private IDBConnection $db;
	private IRootFolder $root;
	private TagService $tagService;
	private IManager $shareManager;
	private IUserSession $userSession;
	private SettingsService $settingsService;
	private IUserManager $userManager;

	public function __construct(
		Util $util,
		IRootFolder $root,
		IDBConnection $db,
		TagService $tagService,
		IManager $shareManager,
		IUserSession $userSession,
		SettingsService $settingsService,
		IUserManager $userManager,
	) {
		$this->util = $util;
		$this->root = $root;
		$this->db = $db;
		$this->tagService = $tagService;
		$this->shareManager = $shareManager;
		$this->userSession = $userSession;
		$this->settingsService = $settingsService;
		$this->userManager = $userManager;
	}

	public function getRoot() : IRootFolder {
		return $this->root;
	}

	public function getPathForUser(File $file) {
		$userFolder = $this->root->getUserFolder($this->userSession->getUser()->getUID());
		return $userFolder->getRelativePath($file->getPath());
	}

	public function getTagService() : TagService {
		return $this->tagService;
	}

	public function normalizeCategoryPath(string $category) : string {
		$cats = explode('/', $category);
		$cats = array_map([$this, 'sanitisePath'], $cats);
		$cats = array_filter($cats, function ($str) {
			return $str !== '';
		});
		return implode('/', $cats);
	}

	public function getCategoryFolder(Folder $notesFolder, string $category, bool $create = true) : Folder {
		$path = $notesFolder->getPath();
		$normalized = $this->normalizeCategoryPath($category);
		if ($normalized !== '') {
			$path .= '/' . $normalized;
		}
		return $this->getOrCreateFolder($path, $create);
	}

	/**
	 * Name of the folder a note's attachments (uploaded via the API) are stored in.
	 */
	public function getAttachmentFolderName(int $noteId) : string {
		return '.attachments.' . $noteId;
	}

	/**
	 * Move a note's attachment folder along with the note when its category changes.
	 */
	public function moveAttachmentFolder(Folder $oldParent, Folder $newParent, int $noteId) : void {
		if ($oldParent->getPath() === $newParent->getPath()) {
			return;
		}
		$folderName = $this->getAttachmentFolderName($noteId);
		if (!$oldParent->nodeExists($folderName) || $newParent->nodeExists($folderName)) {
			return;
		}
		$attachmentFolder = $oldParent->get($folderName);
		if ($attachmentFolder instanceof Folder) {
			$attachmentFolder->move($newParent->getPath() . '/' . $folderName);
		}
	}

	/**
	 * Delete a note's attachment folder, if it exists.
	 */
	public function deleteAttachmentFolder(Folder $parent, int $noteId) : void {
		$folderName = $this->getAttachmentFolderName($noteId);
		if (!$parent->nodeExists($folderName)) {
			return;
		}
		$attachmentFolder = $parent->get($folderName);
		if ($attachmentFolder instanceof Folder) {
			$attachmentFolder->delete();
		}
	}

	/**
	 * get path of file and the title.txt and check if they are the same
	 * file. If not the title needs to be renamed
	 *
	 * @param Folder $folder a folder to the notes directory
	 * @param string $title the filename which should be used
	 * @param string $suffix the suffix (incl. dot) which should be used
	 * @param int $id the id of the note for which the title should be generated
	 *                used to see if the file itself has the title and not a different file for
	 *                checking for filename collisions
	 * @return string the resolved filename to prevent overwriting different
	 *                files with the same title
	 */
	public function generateFileName(Folder $folder, string $title, string $suffix, int $id) : string {
		$title = $this->getSafeTitle($title);
		$filename = $title . $suffix;

		// if file does not exist, that name has not been taken. Similar we don't
		// need to handle file collisions if it is the filename did not change
		if (!$folder->nodeExists($filename) || $folder->get($filename)->getId() === $id) {
			return $filename;
		} else {
			// increments name (2) to name (3)
			$match = preg_match('/\s\((?P<id>\d+)\)$/u', $title, $matches);
			if ($match) {
				$newId = ((int)$matches['id']) + 1;
				$baseTitle = preg_replace('/\s\(\d+\)$/u', '', $title);
				$idSuffix = ' (' . $newId . ')';
			} else {
				$baseTitle = $title;
				$idSuffix = ' (2)';
			}
			// make sure there's enough room for the ID suffix before appending or it will be
			// trimmed by getSafeTitle() and could cause infinite recursion
			$newTitle = mb_substr($baseTitle, 0, self::MAX_TITLE_LENGTH - mb_strlen($idSuffix), 'UTF-8') . $idSuffix;
			return $this->generateFileName($folder, $newTitle, $suffix, $id);
		}
	}

	public function getSafeTitle(string $content) : string {
		// sanitize: prevent directory traversal, illegal characters and unintended file names
		$content = $this->sanitisePath($content);

		// generate title from the first line of the content
		$splitContent = preg_split("/\R/u", $content, 2);
		$title = trim($splitContent[0]);

		// replace (Unicode) white-space with normal space
		$title = preg_replace('/\s/u', ' ', $title);

		// using a maximum of 100 chars should be enough
		$title = mb_substr($title, 0, self::MAX_TITLE_LENGTH, 'UTF-8');

		// ensure that title is not empty
		if ($title === '') {
			$title = $this->util->l10n->t('New note');
		}

		return $title;
	}

	/** removes characters that are illegal in a file or folder name on some operating systems */
	private function sanitisePath(string $str) : string {
		// remove characters which are illegal on Windows (includes illegal characters on Unix/Linux)
		// prevents also directory traversal by eliminiating slashes
		// see also \OC\Files\Storage\Common::verifyPosixPath(...)
		$str = str_replace(['*', '|', '/', '\\', ':', '"', '<', '>', '?'], '', $str);

		// if mysql doesn't support 4byte UTF-8, then remove those characters
		// see \OC\Files\Storage\Common::verifyPath(...)
		if (!$this->db->supports4ByteText()) {
			$str = preg_replace('%(?:
                \xF0[\x90-\xBF][\x80-\xBF]{2}      # planes 1-3
              | [\xF1-\xF3][\x80-\xBF]{3}          # planes 4-15
              | \xF4[\x80-\x8F][\x80-\xBF]{2}      # plane 16
              )%xs', '', $str);
		}

		// prevent file to be hidden
		$str = preg_replace('/^[\.\s]+/mu', '', $str);
		return trim($str);
	}

	public function stripMarkdown(string $str) : string {
		// prepare content: remove markdown characters and empty spaces
		$str = preg_replace("/^\s*[*+-]\s+/mu", '', $str); // list item
		$str = preg_replace("/^#+\s+(.*?)\s*#*$/mu", '$1', $str); // headline
		$str = preg_replace('/^(=+|-+)$/mu', '', $str); // separate line for headline
		$str = preg_replace("/(\*+|_+)(.*?)\\1/mu", '$2', $str); // emphasis
		return $str;
	}

	/**
	 * Finds a folder and creates it if non-existent
	 * @param string $path path to the folder
	 * @return Folder
	 */
	public function getOrCreateFolder(string $path, bool $create = true) : Folder {
		$folder = null;
		if ($this->root->nodeExists($path)) {
			$folder = $this->root->get($path);
		} elseif ($create) {
			$folder = $this->root->newFolder($path);
		}

		if (!($folder instanceof Folder)) {
			throw new NotesFolderException($path . ' is not a folder');
		}

		return $folder;
	}

	public function getNotesFolderUserPath(string $userId, bool $saveInitial = false): ?string {
		try {
			$notesFolder = $this->settingsService->getValueString($userId, 'notesPath', $saveInitial);
			return $notesFolder;
		} catch (NotesFolderException $e) {
			$this->util->logger->debug("Failed to get notes folder for user $userId: " . $e->getMessage());
			return null;
		}
	}

	public function getOrCreateNotesFolder(string $userId, bool $create = true) : Folder {
		$userFolder = $this->getRoot()->getUserFolder($userId);
		$notesPath = $this->settingsService->getValueString($userId, 'notesPath');

		['path' => $defaultPath, 'folder' => $folder] = $this->settingsService->getDefaultNotesNode($userId);
		$allowShared = $notesPath !== $defaultPath;

		if ($allowShared) {
			try {
				$folder = $userFolder->get($notesPath);
			} catch (NotFoundException) {
				$folder = null;
			}
		}

		$updateNotesPath = false;
		if ($folder instanceof Folder) {
			if (!$allowShared && $folder->isShared()) {
				$notesPath = $userFolder->getNonExistingName($notesPath);
				$folder = $userFolder->newFolder($notesPath);
				$updateNotesPath = true;
			}
		} elseif ($create) {
			$folder = $userFolder->newFolder($notesPath);
			$updateNotesPath = true;
		}

		if (!($folder instanceof Folder)) {
			throw new NotesFolderException($notesPath . ' is not a folder');
		}

		if ($updateNotesPath) {
			$this->settingsService->set($userId, [
				'notesPath' => $notesPath,
			], true);
		}

		return $folder;
	}

	/*
	 * Delete a folder and it's parent(s) if it's/they're empty
	 * @param Folder $folder folder to delete
	 * @param Folder $notesFolder root notes folder
	 */
	public function deleteEmptyFolder(Folder $folder, Folder $notesFolder) : void {
		$content = $folder->getDirectoryListing();
		$isEmpty = !count($content);
		$isNotesFolder = $folder->getPath() === $notesFolder->getPath();
		if ($isEmpty && !$isNotesFolder) {
			$this->util->logger->debug('Deleting empty category folder ' . $folder->getPath());
			$parent = $folder->getParent();
			$folder->delete();
			$this->deleteEmptyFolder($parent, $notesFolder);
		}
	}

	/**
	 * Checks if there is enough space left on storage. Throws an Exception if storage is not sufficient.
	 * @param Folder $folder that needs storage
	 * @param int $requiredBytes amount of storage needed in $folder
	 * @throws InsufficientStorageException
	 */
	public function ensureSufficientStorage(Folder $folder, int $requiredBytes) : void {
		/** @var int|float|false $availableBytes */
		$availableBytes = $folder->getFreeSpace();
		if ($availableBytes !== false && $availableBytes >= 0 && $availableBytes < $requiredBytes) {
			$this->util->logger->error(
				'Insufficient storage in ' . $folder->getPath() . ': '
				. 'available are ' . (string)$availableBytes . '; '
				. 'required are ' . $requiredBytes
			);
			throw new InsufficientStorageException($requiredBytes . ' are required in ' . $folder->getPath());
		}
	}

	/**
	 * Checks if the file/folder is writable. Throws an Exception if not.
	 * @param Node $node to be checked
	 * @throws NoteNotWritableException
	 */
	public function ensureNoteIsWritable(Node $node) : void {
		if (!$node->isUpdateable()) {
			throw new NoteNotWritableException();
		}
	}

	/**
	 * Share types a note is reported as shared through, in this order.
	 *
	 * TYPE_USERGROUP is left out: it is the per-user half of a group share and
	 * would double-report one share.
	 *
	 * @var list<IShare::TYPE_*>
	 * @psalm-suppress DeprecatedConstant TYPE_SCIENCEMESH is reported for shares
	 *   that already exist, so it cannot be dropped from the list
	 */
	private const SHARE_TYPES = [
		IShare::TYPE_USER,
		IShare::TYPE_GROUP,
		IShare::TYPE_LINK,
		IShare::TYPE_REMOTE,
		IShare::TYPE_EMAIL,
		IShare::TYPE_ROOM,
		IShare::TYPE_DECK,
		IShare::TYPE_SCIENCEMESH,
	];

	/**
	 * Candidate share types per file id, or null when nothing has been
	 * preloaded. getSharesInFolder() reports shares that getSharesBy() filters
	 * out — expired ones, those of disabled users, and link or email shares
	 * whose owner may no longer create them. A type maps to true when one of
	 * its shares is certain to pass that filter, and to false when it has to be
	 * confirmed with getSharesBy() before it is reported.
	 *
	 * A file id present with an empty list means "not shared".
	 *
	 * @var array<int, array<int, bool>>|null
	 */
	private ?array $cachedShareTypes = null;

	/**
	 * Preload the share types for a whole notes tree.
	 *
	 * Every folder has to be passed in: getSharesInFolder() only looks at a
	 * folder's direct children and the server rejects $shallow = false. It
	 * reports what one user has shared, so a lookup answers for a note only
	 * when that note is a direct child of the folder and carries the same
	 * owner the lookup ran as. A note the walk found elsewhere — one shared
	 * into the tree on its own, beside a folder from the same owner — is left
	 * out of the cache and falls back to a per-note lookup.
	 *
	 * @param list<Folder> $folders every folder of the notes tree, the notes folder included
	 * @param array<int, File> $files the notes the caller is going to ask about, by id
	 */
	public function loadShareTypes(array $folders, array $files): void {
		$this->cachedShareTypes = null;

		$byOwnerAndParent = self::indexByParent($files);
		$collected = [];

		foreach ($folders as $folder) {
			$owner = $folder->getOwner();
			if ($owner === null) {
				return;
			}

			$uid = $owner->getUID();
			$covered = $byOwnerAndParent[$uid][rtrim($folder->getPath(), '/')] ?? [];
			if ($covered === []) {
				continue;
			}

			$collected += array_fill_keys(array_keys($covered), []);
			$sharesByFileId = $this->shareManager->getSharesInFolder($uid, $folder, false);
			foreach ($sharesByFileId as $fileId => $shares) {
				if (!isset($covered[$fileId])) {
					continue;
				}
				foreach ($shares as $share) {
					$type = $share->getShareType();
					$collected[$fileId][$type] = ($collected[$fileId][$type] ?? false) || $this->isCertainlyValid($share, $uid);
				}
			}
		}

		$this->cachedShareTypes = $collected;
	}

	/**
	 * Whether getSharesBy() is known to report the share. A negative answer
	 * only means that the share manager has to decide.
	 */
	private function isCertainlyValid(IShare $share, string $initiator): bool {
		if ($share->isExpired() || $share->getSharedBy() !== $initiator) {
			return false;
		}

		$owner = $this->userManager->get($share->getShareOwner());
		if ($owner?->isEnabled() !== true || $this->userManager->get($initiator)?->isEnabled() !== true) {
			return false;
		}

		return !in_array($share->getShareType(), [IShare::TYPE_LINK, IShare::TYPE_EMAIL], true)
			|| $this->shareManager->shareApiAllowLinks($owner);
	}

	/**
	 * The notes grouped by the lookup that can answer for them: their owner,
	 * then the folder they sit directly in.
	 *
	 * @param array<int, File> $files
	 * @return array<string, array<string, array<int, true>>>
	 */
	private static function indexByParent(array $files): array {
		$byOwnerAndParent = [];
		foreach ($files as $fileId => $file) {
			$owner = $file->getOwner()?->getUID();
			if ($owner !== null) {
				$byOwnerAndParent[$owner][dirname($file->getPath())][$fileId] = true;
			}
		}
		return $byOwnerAndParent;
	}

	/**
	 * @return list<int> share types of $file, in SHARE_TYPES order
	 */
	public function getShareTypes(File $file): array {
		$preloaded = $this->cachedShareTypes[$file->getId()] ?? null;
		$candidates = $preloaded === null
			? self::SHARE_TYPES
			: array_values(array_intersect(self::SHARE_TYPES, array_keys($preloaded)));

		return array_values(array_filter(
			$candidates,
			fn (int $type): bool => ($preloaded[$type] ?? false) || $this->isSharedByOwner($file, $type),
		));
	}

	/**
	 * Asks the share manager, which costs one query.
	 *
	 * @param IShare::TYPE_* $shareType
	 */
	private function isSharedByOwner(File $file, int $shareType): bool {
		$owner = $file->getOwner();
		return $owner !== null
			&& $this->shareManager->getSharesBy($owner->getUID(), $shareType, $file, false, 1, 0) !== [];
	}
}
