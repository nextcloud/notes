<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Notes\Tests\Unit\Service;

use OCA\Notes\AppInfo\SearchProvider;
use OCA\Notes\Service\MetaService;
use OCA\Notes\Service\Note;
use OCA\Notes\Service\NotesService;
use OCA\Notes\Service\NoteUtil;
use OCA\Notes\Service\SettingsService;
use OCA\Notes\Service\TagService;
use OCA\Notes\Service\Util;
use OCA\Notes\Tests\Unit\NotesTestCase;
use OCP\Files\File;
use OCP\Files\FileInfo;
use OCP\Files\Folder;
use OCP\Files\IFilenameValidator;
use OCP\IL10N;
use OCP\IURLGenerator;
use OCP\IUser;
use OCP\Lock\LockedException;
use OCP\Search\ISearchQuery;
use PHPUnit\Framework\Attributes\DataProvider;
use Psr\Log\LoggerInterface;

class NotesSearchTest extends NotesTestCase {
	/** @var array<int, array{name: string, modified: int, content: ?string}> by file id */
	private array $files = [];
	/** @var list<int> ids of the files whose content was read */
	private array $contentReads = [];

	private NotesService $notesService;
	private SearchProvider $provider;

	protected function setUp(): void {
		parent::setUp();

		$l10n = $this->createMock(IL10N::class);
		$l10n->method('t')->willReturnArgument(0);
		$util = new Util($l10n, $this->createMock(LoggerInterface::class));

		$folder = $this->createMock(Folder::class);
		$folder->method('getPath')->willReturn('/alice/files/Notes');
		$folder->method('getDirectoryListing')->willReturnCallback(
			fn (): array => array_map($this->file(...), array_keys($this->files)),
		);

		$noteUtil = $this->createMock(NoteUtil::class);
		$noteUtil->util = $util;
		$noteUtil->method('getTagService')->willReturn($this->createMock(TagService::class));
		$noteUtil->method('getOrCreateNotesFolder')->willReturn($folder);
		$noteUtil->method('stripMarkdown')->willReturnArgument(0);
		$noteUtil->expects(self::never())->method('getShareTypes');

		$this->notesService = new NotesService(
			$this->createMock(MetaService::class),
			$this->createMock(SettingsService::class),
			$noteUtil,
			$this->createMock(IFilenameValidator::class),
		);
		$this->provider = new SearchProvider($util, $this->notesService, $this->createMock(IURLGenerator::class));
	}

	private function file(int $id): File {
		['name' => $name, 'modified' => $modified, 'content' => $content] = $this->files[$id];
		$file = $this->createMock(File::class);
		$file->method('getType')->willReturn(FileInfo::TYPE_FILE);
		$file->method('getId')->willReturn($id);
		$file->method('getName')->willReturn($name);
		$file->method('getPath')->willReturn('/alice/files/Notes/' . $name);
		$file->method('getMTime')->willReturn($modified);
		$file->method('getContent')->willReturnCallback(function () use ($id, $content): string {
			$this->contentReads[] = $id;
			return $content ?? throw new LockedException('note');
		});
		return $file;
	}

	private function addNote(int $id, string $title, int $modified, ?string $content = ''): void {
		$this->files[$id] = ['name' => $title . '.md', 'modified' => $modified, 'content' => $content];
	}

	/** @return list<int> */
	private function search(string $term, int $limit = 100, int $offset = 0): array {
		return array_map(
			static fn (Note $note): int => $note->getId(),
			$this->notesService->search('alice', $term, $limit, $offset),
		);
	}

	/** @return array{entries: list<string>, isPaginated: bool, cursor: int|string|null} */
	private function page(string $term, int $limit, int|string|null $cursor = null): array {
		$query = $this->createMock(ISearchQuery::class);
		$query->method('getTerm')->willReturn($term);
		$query->method('getLimit')->willReturn($limit);
		$query->method('getCursor')->willReturn($cursor);
		$user = $this->createMock(IUser::class);
		$user->method('getUID')->willReturn('alice');

		/** @var array{entries: list<\OCP\Search\SearchResultEntry>, isPaginated: bool, cursor: int|string|null} $result */
		$result = $this->provider->search($user, $query)->jsonSerialize();
		return [
			'entries' => array_map(static fn ($entry): string => $entry->jsonSerialize()['title'], $result['entries']),
			'isPaginated' => $result['isPaginated'],
			'cursor' => $result['cursor'],
		];
	}

	public function testEveryTermHasToMatchTitleOrContent(): void {
		$this->addNote(1, 'Shopping', 10, 'milk and bread');
		$this->addNote(2, 'Milk', 20, 'about cows');
		$this->addNote(3, 'Bread', 30, 'with MILK');
		$this->addNote(4, 'Other', 40, 'nothing');

		self::assertSame([3, 2, 1], $this->search('milk'));
		self::assertSame([3, 1], $this->search('milk bread'));
		self::assertSame([4, 3, 2, 1], $this->search(''));
	}

	public function testContentIsOnlyReadWhenTheTitleDoesNotMatch(): void {
		$this->addNote(1, 'Milk', 10, 'about cows');
		$this->addNote(2, 'Other', 20, 'milk');

		self::assertSame([2, 1], $this->search('milk'));
		self::assertSame([2], $this->contentReads);
	}

	public function testTheSearchStopsAtTheLimit(): void {
		foreach (range(1, 10) as $id) {
			$this->addNote($id, 'Note' . $id, $id, 'milk');
		}

		self::assertSame([10, 9, 8], $this->search('milk', 3));
		self::assertSame([10, 9, 8], $this->contentReads);
	}

	public function testAnUnreadableNoteIsSkippedUnlessItsTitleMatches(): void {
		$this->addNote(1, 'Broken', 10, null);
		$this->addNote(2, 'Fine', 20, 'broken');

		self::assertSame([2, 1], $this->search('broken'));
		self::assertSame([], $this->search('milk'));
	}

	public function testPagesContainEveryNoteOnceInOrder(): void {
		foreach ([5, 5, 5, 9, 1, 5, 7] as $i => $modified) {
			$this->addNote($i + 1, 'Note' . ($i + 1), $modified, 'milk');
		}

		$titles = [];
		$cursor = null;
		$pages = 0;
		do {
			$page = $this->page('milk', 2, $cursor);
			$titles = [...$titles, ...$page['entries']];
			$cursor = $page['cursor'];
			$pages++;
		} while ($page['isPaginated']);

		self::assertSame(['Note4', 'Note7', 'Note6', 'Note3', 'Note2', 'Note1', 'Note5'], $titles);
		self::assertSame(4, $pages);
		self::assertNull($cursor);
	}

	public function testAFullLastPageIsNotPaginated(): void {
		$this->addNote(1, 'A', 1, 'milk');
		$this->addNote(2, 'B', 2, 'milk');

		self::assertSame(['entries' => ['B', 'A'], 'isPaginated' => false, 'cursor' => null], $this->page('milk', 2));
	}

	public function testTheOffsetCountsMatchingNotesOnly(): void {
		$this->addNote(1, 'Milk', 10);
		$this->addNote(2, 'Other', 20);
		$this->addNote(3, 'More milk', 30);
		$this->addNote(4, 'Milk again', 40);

		self::assertSame([3, 1], $this->search('milk', 100, 1));
		self::assertSame([], $this->search('milk', 100, 3));
	}

	public function testTheCursorIsTheNumberOfNotesShownSoFar(): void {
		foreach (range(1, 5) as $id) {
			$this->addNote($id, 'Note' . $id, $id, 'milk');
		}

		self::assertSame(2, $this->page('milk', 2)['cursor']);
		self::assertSame(
			['entries' => ['Note3', 'Note2'], 'isPaginated' => true, 'cursor' => 4],
			$this->page('milk', 2, '2'),
		);
		self::assertSame(['entries' => [], 'isPaginated' => false, 'cursor' => null], $this->page('milk', 2, 5));
	}

	/** @return array<string, array{string}> */
	public static function invalidCursors(): array {
		return ['empty' => [''], 'text' => ['abc'], 'negative' => ['-3']];
	}

	#[DataProvider('invalidCursors')]
	public function testAnInvalidCursorStartsAtTheBeginning(string $cursor): void {
		$this->addNote(1, 'A', 1, 'milk');

		self::assertSame(['A'], $this->page('milk', 5, $cursor)['entries']);
	}
}
