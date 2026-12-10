<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Notes\Tests\Unit\Service;

use OCA\Notes\AppInfo\Application;
use OCA\Notes\Service\SettingsService;
use OCP\IConfig;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;

class SettingsServiceTest extends TestCase {
	private IConfig&MockObject $config;
	private SettingsService $service;

	protected function setUp(): void {
		parent::setUp();

		$this->config = $this->createMock(IConfig::class);
		$this->config->method('getAppValue')->willReturnArgument(2);
		$this->config->method('getUserValue')->willReturn('{}');

		$reflection = new \ReflectionClass(SettingsService::class);
		$this->service = $reflection->newInstanceWithoutConstructor();

		$configProperty = $reflection->getProperty('config');
		$configProperty->setValue($this->service, $this->config);
		$attrsProperty = $reflection->getProperty('attrs');
		$attrsProperty->setValue($this->service, [
			'noteMode' => [
				'default' => 'edit',
				'validate' => static fn (mixed $value): string => in_array($value, ['edit', 'preview'], true) ? $value : 'edit',
			],
		]);
	}

	public function testIgnoresUnknownRequestParameters(): void {
		$this->config->expects($this->once())
			->method('setUserValue')
			->with(
				'user1',
				Application::APP_ID,
				'settings',
				$this->callback(static fn (string $settings): bool => json_decode($settings, true) === ['noteMode' => 'preview']),
			);

		$this->service->set('user1', [
			'_route' => 'notes.settings.set',
			'noteMode' => 'preview',
		]);
	}

	public function testIgnoresUnknownParametersWhenWritingDefaults(): void {
		$this->config->expects($this->once())
			->method('setUserValue')
			->with(
				'user1',
				Application::APP_ID,
				'settings',
				$this->callback(static fn (string $settings): bool => json_decode($settings, true) === ['noteMode' => 'preview']),
			);

		$this->service->set('user1', [
			'_route' => 'notes.settings.set',
			'noteMode' => 'preview',
		], true);
	}
}
