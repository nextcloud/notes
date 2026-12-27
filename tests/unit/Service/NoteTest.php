<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Notes\Tests\Unit\Service;

use OCA\Notes\Service\Note;
use OCA\Notes\Service\NoteUtil;
use OCA\Notes\Tests\Unit\NotesTestCase;
use OCP\Files\File;
use OCP\Files\Folder;
use PHPUnit\Framework\Attributes\DataProvider;

class NoteTest extends NotesTestCase {
	private const NOTES_PATH = '/alice/files/Notes';

	private NoteUtil $noteUtil;

	protected function setUp(): void {
		parent::setUp();
		$this->noteUtil = $this->createNoteUtil();
	}

	/**
	 * @param string|false $content what the storage returns for getContent()
	 */
	private function note(string $path, string|false $content = '', int $size = 1): Note {
		$file = $this->createMock(File::class);
		$file->method('getName')->willReturn(basename($path));
		$file->method('getPath')->willReturn($path);
		$file->method('getContent')->willReturn($content);
		$file->method('getSize')->willReturn($size);

		$notesFolder = $this->createMock(Folder::class);
		$notesFolder->method('getPath')->willReturn(self::NOTES_PATH);

		return new Note($file, $notesFolder, $this->noteUtil);
	}

	/**
	 * @return array<string, array{0: string, 1: string}>
	 */
	public static function fileNames(): array {
		return [
			'txt' => ['Shopping.txt', 'Shopping'],
			'md' => ['Shopping.md', 'Shopping'],
			'dots in name' => ['v1.2.notes.md', 'v1.2.notes'],
			'no extension' => ['Makefile', 'Makefile'],
			'unicode' => ['Grüße 日本語.md', 'Grüße 日本語'],
			'numbered collision' => ['Shopping (2).txt', 'Shopping (2)'],
		];
	}

	#[DataProvider('fileNames')]
	public function testTitleComesFromTheFileName(string $fileName, string $expected): void {
		self::assertSame($expected, $this->note(self::NOTES_PATH . '/' . $fileName)->getTitle());
	}

	public function testNoteDirectlyInTheNotesFolderHasNoCategory(): void {
		self::assertSame('', $this->note(self::NOTES_PATH . '/loose.txt')->getCategory());
	}

	public function testCategoryIsTheFullPathBelowTheNotesFolder(): void {
		self::assertSame(
			'Work/Projects/2026',
			$this->note(self::NOTES_PATH . '/Work/Projects/2026/a.txt')->getCategory(),
		);
	}

	public function testUtf8ByteOrderMarkIsStripped(): void {
		self::assertSame('# Heading', $this->note(self::NOTES_PATH . '/a.md', "\u{FEFF}# Heading")->getContent());
	}

	public function testEmptyFileOnObjectStorageReadsAsEmptyString(): void {
		// object storage returns false rather than '' for a zero-byte file
		self::assertSame('', $this->note(self::NOTES_PATH . '/a.md', false, 0)->getContent());
	}

	public function testUnreadableContentThrows(): void {
		$note = $this->note(self::NOTES_PATH . '/a.md', false, 42);

		$this->expectException(\Exception::class);
		$note->getContent();
	}

	public function testExcerptSkipsTheTitleLine(): void {
		$note = $this->note(self::NOTES_PATH . '/Shopping.txt', "Shopping\nmilk and eggs");

		self::assertSame('milk and eggs', $note->getExcerpt());
	}

	public function testExcerptStripsMarkdownAndFlattensNewlines(): void {
		$note = $this->note(self::NOTES_PATH . '/Shopping.txt', "Shopping\n- milk\n- eggs");

		self::assertSame("milk\u{2003}eggs", $note->getExcerpt());
	}

	public function testExcerptStripsARepeatedTitleCaseInsensitively(): void {
		$note = $this->note(self::NOTES_PATH . '/Sunday.md', 'SUNDAYs are quiet');

		self::assertSame('s are quiet', $note->getExcerpt());
	}

	public function testExcerptKeepsContentThatOnlySharesTheFirstCharacterOfAMultibyteTitle(): void {
		$note = $this->note(self::NOTES_PATH . '/日本語.md', '日曜日 is Sunday');

		self::assertSame('日曜日 is Sunday', $note->getExcerpt());
	}

	public function testExcerptIsTruncatedWithAnEllipsis(): void {
		$excerpt = $this->note(self::NOTES_PATH . '/a.txt', str_repeat('x', 250))->getExcerpt();

		self::assertSame(101, mb_strlen($excerpt, 'utf-8'));
		self::assertStringEndsWith('…', $excerpt);
	}

	public function testEmptyNoteHasAnEmptyExcerpt(): void {
		self::assertSame('', $this->note(self::NOTES_PATH . '/a.txt', '')->getExcerpt());
	}
	public function testMetadataIsExcludedFromExcerptButNotContent(): void {
		$content = "<!-- ncnotes:metadata v1\ncolor=sky\n-->\n\nShopping\nmilk and eggs";
		$note = $this->note(self::NOTES_PATH . '/Shopping.md', $content);
		self::assertSame($content, $note->getContent());
		self::assertSame('milk and eggs', $note->getExcerpt());
	}

	public function testPreserveModifiedOnlyWhenMarkdownBodyIsUnchanged(): void {
		$original = "<!-- ncnotes:metadata v1\ncolor=sky\n-->\n\nShopping";
		$parent = $this->createMock(Folder::class);
		$parent->method('getFreeSpace')->willReturn(100000);
		foreach (['Shopping' => true, 'Changed' => false] as $body => $metadataOnly) {
			$file = $this->createMock(File::class);
			$file->method('getParent')->willReturn($parent);
			$file->method('isUpdateable')->willReturn(true);
			$file->method('getContent')->willReturn($original);
			$file->method('getMTime')->willReturn(123456);
			$updated = "<!-- ncnotes:metadata v1\ncolor=rose\n-->\n\n" . $body;
			$file->expects(self::once())->method('putContent')->with($updated);
			if ($metadataOnly) {
				$file->expects(self::once())->method('touch')->with(123456);
			} else {
				$file->expects(self::never())->method('touch');
			}
			(new Note($file, $parent, $this->noteUtil))->setContent($updated, true);
		}
	}

	public static function deletionPermissions(): array {
		return [
			'writable and deletable' => [true, true, true],
			'writable without delete' => [true, false, false],
			'read-only with delete' => [false, true, false],
			'read-only without delete' => [false, false, false],
		];
	}

	#[DataProvider('deletionPermissions')]
	public function testDeletionPermission(bool $writable, bool $deletable, bool $expected): void {
		$file = $this->createMock(File::class);
		$file->method('isUpdateable')->willReturn($writable);
		$file->method('isDeletable')->willReturn($deletable);
		$note = new Note($file, $this->createMock(Folder::class), $this->noteUtil);
		self::assertSame($expected, $note->getDeletable());
	}

	public static function creationTimes(): array {
		return [
			'known timestamp' => [123456, false],
			'unknown timestamp' => [0, false],
			'excluded timestamp' => [123456, true],
		];
	}

	#[DataProvider('creationTimes')]
	public function testCreationTimeIsOptional(int $created, bool $excluded): void {
		$file = $this->createMock(File::class);
		$file->expects($excluded ? self::never() : self::once())->method('getCreationTime')->willReturn($created);
		$noteUtil = $this->createMock(NoteUtil::class);
		$noteUtil->util = $this->noteUtil->util;
		$noteUtil->method('getPathForUser')->willReturn('/Notes/note.md');
		$noteUtil->method('getShareTypes')->willReturn([]);
		$exclude = ['id', 'title', 'modified', 'category', 'favorite', 'readonly', 'deletable', 'content'];
		if ($excluded) {
			$exclude[] = 'created';
		}
		$data = (new Note($file, $this->createMock(Folder::class), $noteUtil))->getData($exclude);
		if (!$excluded && $created > 0) {
			self::assertSame($created, $data['created']);
		} else {
			self::assertArrayNotHasKey('created', $data);
		}
	}

}
