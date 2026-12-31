<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Notes\Tests\Unit\Service;

use OCA\Notes\AppInfo\Application;
use OCA\Notes\Service\SettingsService;
use OCP\App\IAppManager;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\IConfig;
use OCP\IL10N;
use PHPUnit\Framework\TestCase;

class BoardSettingsPersistenceTest extends TestCase {
	private array $preferences = [];

	private function freshService(): SettingsService {
		$config = $this->createMock(IConfig::class);
		$config->method('getAppValue')->willReturnArgument(2);
		$config->method('getUserValue')->willReturnCallback(function ($uid, $app, $key) {
			self::assertSame(Application::APP_ID, $app);
			self::assertSame('settings', $key);
			return $this->preferences[$uid] ?? '';
		});
		$config->method('setUserValue')->willReturnCallback(function ($uid, $app, $key, $value) {
			self::assertSame(Application::APP_ID, $app);
			self::assertSame('settings', $key);
			$this->preferences[$uid] = $value;
		});
		$folder = $this->createMock(Folder::class);
		$folder->method('get')->willReturn($this->createMock(Folder::class));
		$root = $this->createMock(IRootFolder::class);
		$root->method('getUserFolder')->willReturn($folder);
		return new SettingsService($config, $this->createMock(IL10N::class), $root, $this->createMock(IAppManager::class));
	}

	public function testOptInSurvivesFreshServiceAndOtherSettingsChanges(): void {
		self::assertFalse($this->freshService()->getValueBool('alice', 'boardViewEnabled'));
		$this->freshService()->set('alice', ['boardViewEnabled' => true]);
		self::assertTrue(json_decode($this->preferences['alice'], true)['boardViewEnabled']);
		self::assertTrue($this->freshService()->getValueBool('alice', 'boardViewEnabled'));
		self::assertFalse($this->freshService()->getValueBool('bob', 'boardViewEnabled'));

		$this->freshService()->setPublic('alice', ['loadRecentOnStartUp' => false, 'boardViewEnabled' => false]);
		self::assertTrue($this->freshService()->getValueBool('alice', 'boardViewEnabled'));
		self::assertObjectNotHasProperty('boardViewEnabled', $this->freshService()->getPublic('alice'));

		$this->freshService()->set('alice', ['boardViewEnabled' => false]);
		self::assertFalse($this->freshService()->getValueBool('alice', 'boardViewEnabled'));
		self::assertArrayNotHasKey('boardViewEnabled', json_decode($this->preferences['alice'], true));
	}

	public function testDarkModeIsPrivatePersistentAndIndependentOfBoardView(): void {
		self::assertFalse($this->freshService()->getValueBool('alice', 'notesDarkMode'));
		$this->freshService()->set('alice', ['notesDarkMode' => true, 'boardViewEnabled' => true]);
		self::assertTrue($this->freshService()->getValueBool('alice', 'notesDarkMode'));
		self::assertFalse($this->freshService()->getValueBool('bob', 'notesDarkMode'));
		$this->freshService()->setPublic('alice', ['notesDarkMode' => false, 'loadRecentOnStartUp' => false]);
		self::assertTrue($this->freshService()->getValueBool('alice', 'notesDarkMode'));
		self::assertObjectNotHasProperty('notesDarkMode', $this->freshService()->getPublic('alice'));
		$this->freshService()->set('alice', ['boardViewEnabled' => false]);
		self::assertTrue($this->freshService()->getValueBool('alice', 'notesDarkMode'));
		$this->freshService()->set('alice', ['notesDarkMode' => false]);
		self::assertFalse($this->freshService()->getValueBool('alice', 'notesDarkMode'));
		self::assertArrayNotHasKey('notesDarkMode', json_decode($this->preferences['alice'], true));
	}

}
