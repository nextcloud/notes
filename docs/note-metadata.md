<!--
  - SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
# Note metadata (V1)

The experimental board uses per-note metadata stored in an HTML comment at the beginning of the Markdown file. The file remains the source of truth: no separate order file, database schema or migration is required. Clients that render Markdown can hide the comment. Editors must preserve the whole file, including the comment, to retain metadata.

Example:

```markdown
<!-- ncnotes:metadata v1
created-by=web
created-at=2018-07-17T12:00:00.000Z
modified-at=2026-12-22T09:00:00.000Z
reordered-at=2026-12-23T09:00:00.000Z
color=sky
color-at=2026-12-22T10:00:00.000Z
order-other=2@2026-12-23T09:00:00.000Z
order-favorite=auto
-->

Note body
```

The header is separated from the body by an empty line. Values are single-line strings. Timestamps are ISO 8601 instants with an explicit UTC offset; `unknown` represents an unavailable timestamp.

| Key | Meaning |
| --- | --- |
| `created-by` | Origin of the note (`web` for newly created web notes, `unknown` when unavailable; existing client origin strings are retained). |
| `created-at` | Original creation instant, independent of last edit or import date. |
| `created-date` | Optional date-only historical value in YYYY-MM-DD format, used when an instant is unavailable. |
| `modified-at` | Logical modification instant for the note (not a color or ordering revision). |
| `reordered-at` | Last manual reorder or reset. |
| `color` | Shared palette ID: `default`, `sage`, `sky`, `sand`, `rose`, `lavender`, or `aqua`. |
| `color-at` | Revision instant of the color choice. |
| `order-other`, `order-favorite` | Independent ordering records for normal and favorite notes. Each is `auto`, `auto@instant` (an explicit reset), or a zero-based slot followed by `@instant`. |

Automatic notes are ordered by creation time descending, with the note ID as a deterministic tie breaker. The original creation instant takes precedence over date-only metadata; the storage creation time is a fallback. Unknown creation dates sort after known dates. Manual slots reserve positions within their own section. Notes created after the slot revision can appear ahead of the reservation. Editing text, changing colors or toggling favorites does not reassign the other section's slot. The placement algorithm is shared in behavior with the corresponding Android implementation.

Files without metadata are accepted; the web client initializes metadata on creation or suitable edits. No bulk rewrite is performed at startup. Unknown V1 keys are retained when serializing; unsupported or malformed reserved headers are not silently rewritten by the metadata layer. The Markdown editor is used for managed files because the separate rich-text editor may normalize away comments.

The board obtains a complete body-less index, compares ETags and cached data, and downloads only stale or missing full documents (with bounded concurrency). The complete Markdown file is transmitted on content writes. Metadata updates use the existing ETag precondition and retry a concurrent update once. Metadata-only writes preserve the native modification timestamp when the Markdown body has not changed. Color and order records merge independently using their revision instants, including explicit resets. Text is merged automatically only when both edited bodies agree or one still matches their common ancestor; different concurrent text edits require a user choice. Keeping both creates a separate note with a fresh creation instant and automatic ordering.

The format is backwards-compatible as Markdown text, not with editors that strip HTML comments. Existing Notes versions and third-party clients can still read/write the file but may not preserve metadata. Server API versions remain unchanged.
