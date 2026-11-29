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
	private int $defaultCalls = 0;

	protected function setUp(): void {
		parent::setUp();

		$this->config = $this->createMock(IConfig::class);
		$this->config->method('getUserValue')->willReturn('{}');

		$reflection = new \ReflectionClass(SettingsService::class);
		$this->service = $reflection->newInstanceWithoutConstructor();
		$reflection->getProperty('config')->setValue($this->service, $this->config);
		$reflection->getProperty('attrs')->setValue($this->service, [
			'noteMode' => [
				'default' => function () {
					$this->defaultCalls++;
					return 'edit';
				},
				'validate' => static fn (mixed $value): string => (string)$value,
			],
		]);
	}

	public function testWritesNonNullValuesWithoutResolvingDefaults(): void {
		$this->config->expects($this->once())
			->method('setUserValue')
			->with(
				'user1',
				Application::APP_ID,
				'settings',
				$this->callback(static fn (string $settings): bool => json_decode($settings, true) === ['noteMode' => 'edit']),
			);

		$this->service->set('user1', ['noteMode' => 'edit']);

		$this->assertSame(0, $this->defaultCalls);
	}

	public function testNullValuesAreNotWritten(): void {
		$this->config->expects($this->once())
			->method('setUserValue')
			->with(
				'user1',
				Application::APP_ID,
				'settings',
				$this->callback(static fn (string $settings): bool => json_decode($settings, true) === []),
			);

		$this->service->set('user1', ['noteMode' => null]);
	}
}
