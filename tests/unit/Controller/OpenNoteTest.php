<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Notes\Tests\Unit\Controller;

use OCA\Notes\Controller\PageController;
use OCA\Notes\Service\NotesService;
use OCA\Notes\Service\SettingsService;
use OCP\AppFramework\Services\IInitialState;
use OCP\EventDispatcher\IEventDispatcher;
use OCP\IConfig;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUser;
use OCP\IUserSession;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

class OpenNoteTest extends TestCase {
	public static function views(): array {
		return [
			'board' => [true, 'notes.page.indexboardnote', '/apps/notes/board/note/42'],
			'list' => [false, 'notes.page.indexnote', '/apps/notes/note/42'],
			'no session' => [null, 'notes.page.indexnote', '/apps/notes/note/42'],
		];
	}

	#[DataProvider('views')]
	public function testOpenNoteUsesCurrentUserPreference(?bool $enabled, string $route, string $url): void {
		$user = null;
		if ($enabled !== null) {
			$user = $this->createMock(IUser::class);
			$user->method('getUID')->willReturn('alice');
		}
		$session = $this->createMock(IUserSession::class);
		$session->method('getUser')->willReturn($user);
		$settings = $this->createMock(SettingsService::class);
		if ($enabled === null) {
			$settings->expects(self::never())->method('getValueBool');
		} else {
			$settings->expects(self::once())->method('getValueBool')->with('alice', 'boardViewEnabled')->willReturn($enabled);
		}
		$urls = $this->createMock(IURLGenerator::class);
		$urls->expects(self::once())->method('linkToRoute')->with($route, ['id' => 42])->willReturn($url);
		$controller = new PageController(
			'notes',
			$this->createMock(IRequest::class),
			$this->createMock(NotesService::class),
			$settings,
			$this->createMock(IConfig::class),
			$session,
			$urls,
			$this->createMock(IEventDispatcher::class),
			$this->createMock(IInitialState::class),
			$this->createMock(LoggerInterface::class),
		);
		self::assertSame($url, $controller->openNote(42)->getRedirectURL());
	}
}
