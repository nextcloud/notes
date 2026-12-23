<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Notes\Tests\Unit\Controller;

use OCA\Notes\Controller\Helper;
use OCA\Notes\Controller\NotesController;
use OCA\Notes\Service\Note;
use OCA\Notes\Service\NotesService;
use OCA\Notes\Service\SettingsService;
use OCP\Files\IMimeTypeDetector;
use OCP\Files\Lock\ILockManager;
use OCP\IConfig;
use OCP\IL10N;
use OCP\IRequest;
use PHPUnit\Framework\TestCase;

class NoteViewTrackingTest extends TestCase {
	public function testOnlyOpeningANoteChangesLastViewedNote(): void {
		$note = $this->createMock(Note::class);
		$notes = $this->createMock(NotesService::class);
		$notes->expects(self::exactly(2))->method('get')->with('alice', 42)->willReturn($note);
		$helper = $this->createMock(Helper::class);
		$helper->method('getUID')->willReturn('alice');
		$helper->method('handleErrorResponse')->willReturnCallback(static fn (callable $respond) => $respond());
		$data = ['id' => 42, 'etag' => 'same-etag', 'content' => 'Markdown'];
		$helper->method('getNoteData')->with($note)->willReturn($data);
		$config = $this->createMock(IConfig::class);
		$config->expects(self::once())->method('setUserValue')->with('alice', 'notes', 'notesLastViewedNote', '42');

		$controller = new NotesController(
			'notes',
			$this->createMock(IRequest::class),
			$notes,
			$this->createMock(ILockManager::class),
			$this->createMock(SettingsService::class),
			$helper,
			$config,
			$this->createMock(IL10N::class),
			$this->createMock(IMimeTypeDetector::class),
		);

		self::assertSame($data, $controller->get(42, 0)->getData());
		self::assertSame($data, $controller->get(42)->getData());
	}
}
