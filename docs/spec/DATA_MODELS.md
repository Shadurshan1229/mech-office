# MECH Office - Data Models

Last updated: 2026-12-24

No database and no backend. Everything lives on the local disk:
- Settings + recent files: `tauri-plugin-store` JSON in the app data dir
- Signatures: PNG files + an index in the app data dir
- Render cache: OS temp dir, safe to delete at any time

App data dir: `%APPDATA%\MECH Office\` on Windows, `~/Library/Application Support/MECH Office/` on macOS. Always resolve it through Tauri's path API, never hardcode it.

---

## Settings

**Purpose:** user preferences. Stored in `settings.json`.

| Field | Type | Required | Notes |
|---|---|---|---|
| theme | `'light' \| 'dark' \| 'system'` | yes | Default `system` |
| density | `'comfortable' \| 'compact'` | yes | Default `comfortable` |
| saveLocation | `'next-to-original' \| 'ask' \| string` | yes | A string is a fixed folder path |
| nameSuffix | string | yes | Default `' - {tool}'` -> `Q4 pack - compressed.pdf` |
| reopenLastFiles | boolean | yes | Default `true` |
| compressPreset | `'light' \| 'balanced' \| 'strong'` | yes | Default `balanced` |
| openFilesIn | `'preview' \| 'office'` | yes | Default `preview`. For PDFs and images from Explorer or Finder. Also read by Rust (ADR-014) |
| checkForUpdates | boolean | yes | Default `true` (ADR-012) |
| testVersions | boolean | yes | Default `false`. Also offers test versions (ADR-020) |
| recentLimit | number | yes | Default `20` |

Validate with Zod on load. On invalid or missing file, fall back to defaults and rewrite.

---

## RecentFile

**Purpose:** "Recent" list on the home and PDF screens. Stored in `settings.json` under `recent`.

| Field | Type | Required | Notes |
|---|---|---|---|
| path | string | yes | Absolute path. Unique key |
| name | string | yes | File name for display |
| sizeBytes | number | yes | |
| pageCount | number | yes | 0 for Markdown |
| openedAt | string (ISO) | yes | |

If a file no longer exists, show it greyed with "Missing" and allow remove. Never delete anything on disk.

---

## Session

**Purpose:** the tabs to open again on start. Stored in `settings.json` under `session`. Empty while `reopenLastFiles` is off.

| Field | Type | Notes |
|---|---|---|
| paths | string[] | Files with a tab, in order |
| active | string \| null | The one in front. Null when another screen was |
| markdown | string[] | Markdown files with a tab. Default `[]` |

Files that are gone are named once in a notice, then dropped. Unsaved page changes are not restored.

---

## Draft

**Purpose:** unsaved text of the Markdown app. Stored in `drafts.json`, written 0.8 s after the last change, empty when everything is saved or discarded.

| Field | Type | Notes |
|---|---|---|
| path | string \| null | Null for a document that was never saved |
| name | string | |
| text | string | |
| stamp | string \| null | Version of the file the text started from. If the file has another one now, the app asks which to keep |

---

## OfficeTab

**Purpose:** the open documents of Write, Grid and Deck. Stored in `drafts.json` under `office`. Unsaved work lies next to it in the folder `drafts`, one file per document, named by the id.

| Field | Type | Notes |
|---|---|---|
| id | string (uuid) | |
| app | `'write' \| 'grid' \| 'deck'` | |
| name | string | |
| source | string \| null | The file that was opened. Never written to |
| copy | string \| null | The file this app made for it. Save updates this one |
| stamp | string \| null | Version of `copy`. If the file has another one, the app asks before saving |
| draft | boolean | There is unsaved work |
| front | boolean | Was the tab in front |

---

## Signature

**Purpose:** saved signatures. PNG at `signatures/{id}.png`, index in `signatures/index.json`.

| Field | Type | Required | Notes |
|---|---|---|---|
| id | string (uuid) | yes | |
| name | string | yes | e.g. "Ajai - full" |
| kind | `'drawn' \| 'typed' \| 'imported'` | yes | |
| widthPx / heightPx | number | yes | Drawn signatures export at 1200 x 400, transparent |
| createdAt | string (ISO) | yes | |

Signatures never leave the app data dir except when stamped into a user's PDF.

---

## OpenDocument (in memory only)

**Purpose:** a PDF open in a tab. Lives in the Zustand `documents` store.

| Field | Type | Required | Notes |
|---|---|---|---|
| docId | string | yes | Rust-side handle |
| path | string | yes | |
| name | string | yes | |
| sizeBytes | number | yes | |
| pageCount | number | yes | |

The page plan of a document lives next to it, in the `boards` store:

| Field | Type | Notes |
|---|---|---|
| plan | Section[] | `{ docId, tag, pages: PageRef[] }`, one per file on the board, in output order |
| savedPlan | Section[] | Plan as last saved. If `plan` differs, closing the tab asks first |
| past / future | Section[][] | Undo and redo, 100 steps |
| selected | Set of page keys | UI only |

### PageRef

| Field | Type | Notes |
|---|---|---|
| sourceDocId | string | Lets merge boards mix pages from several files (tag A, B...) |
| sourceIndex | number | 0-based page index in the source file |
| rotation | `0 \| 90 \| 180 \| 270` | Added to the page's own rotation |
| key | string | UI only. Unique per board, so a page and its duplicate differ |

Organize / merge / split work on a page plan (`PageRef[]`) in the UI. Rust only writes the output when the user presses the action button.

---

## Job

**Purpose:** one running or finished tool operation.

| Field | Type | Notes |
|---|---|---|
| jobId | string | |
| tool | `'merge' \| 'split' \| 'compress' \| 'extract-images' \| 'images-to-pdf' \| 'pdf-to-images' \| 'sign' \| 'organize' \| 'markdown' \| 'office'` | |
| status | `'queued' \| 'running' \| 'done' \| 'failed' \| 'cancelled'` | |
| progress | number 0-1 | From Rust progress events |
| docId | string | The tab it was started from. `"images"` for images to PDF |
| outputPaths | string[] | Filled on `done`. Empty if compressing would not make the file smaller |
| inputBytes / outputBytes | number | Used by the done state ("-73%"). `inputBytes` only for compress |
| finishedAt | Date \| null | "Saved to disk 14:02" |
| durationMs | number | "Done in 2.4 s" |
| error | string \| null | Human readable, shown in the inspector |

---

## Rust <-> UI command contracts

All commands are `#[tauri::command]`, async, return `Result<T, EngineError>`. EngineError is serialised as `{ code, message }`.

| Command | Input | Output |
|---|---|---|
| `open_pdf` | `{ path }` | `{ docId, pageCount, sizeBytes, encrypted, pageSizes: [w,h][] }` (PDF points, after rotation) |
| `render_page` | `{ docId, index, scale }` | `{ pngPath, widthPx, heightPx }` (cached file, loaded via asset protocol). `scale` = pixels per PDF point |
| `render_thumbs` | `{ docId, width }` | emits `thumb-ready { docId, index, pngPath }` events |
| `close_pdf` | `{ docId }` | `()` |
| `files_exist` | `{ paths }` | `bool[]` (marks missing recent files) |
| `cancel_job` | `{ jobId }` | `()` |
| `write_page_plan` | `{ jobId, pages: PageRef[], outPath, options: { keepBookmarksAndLinks, bookmarkPerFile, normalizeA4, keepAttachments } }` | `JobResult` (merge, organize, extract pages) |
| `split_pdf` | `{ jobId, docId, parts: { start, end, name }[], outDir, newFolder: string \| null, keepBookmarks }` | `JobResult`. Pages are 1-based and inclusive |
| `estimate_compress` | `{ docId, options: CompressOptions }` | `{ estBytes, imageCount }`. Exact up to 12 images, then extrapolated from a sample |
| `page_links` | `{ docId, index }` | `[{ area, address, page }]`. `area` = left, top, width, height as parts of the page. Leads to an address or to a page (0-based) |
| `open_link` | `{ address }` | Opens a web or mail address in the system's program. Everything else is refused (ADR-022) |
| `preview_compressed` | `{ docId, index, scale, options }` | Like `render_page`, with the page as it will look |
| `compress_pdf` | `{ jobId, docId, options, outPath }` | `JobResult`. No `outputPaths` if the copy would not be smaller |
| `list_images` | `{ docId }` | `ImageInfo[]`, everything found. The UI does the filtering (`src/lib/images.ts`) |
| `preview_image` | `{ docId, id, side }` | Like `render_page`. `side` = longest side in pixels |
| `export_images` | `{ jobId, docId, images: { id, name }[], format: 'original' \| 'png' \| 'jpg', outDir, newFolder: string \| null }` | `JobResult`. `{ext}` in a name becomes the file type |
| `pages_to_images` | `{ jobId, docId, pages: { index, name }[], format: 'png' \| 'jpg', dpi, outDir, newFolder }` | `JobResult`. `index` is 0-based |
| `open_image` | `{ path, side }` | `{ widthPx, heightPx, sizeBytes, previewPath }`, turned upright |
| `images_to_pdf` | `{ jobId, images: { path, rotation }[], setup: { a4, orientation: 'auto' \| 'portrait' \| 'landscape', marginMm }, outPath }` | `JobResult` |
| `stamp_images` | `{ jobId, docId, images, stamps, flatten, outPath }` | `JobResult`. `images`: `{ signature: id }` or `{ png: number[] }` (the date). `stamps`: `{ image, page, rect }`, page 0-based, `rect` = `[x, y, w, h]` in points from the top left of the page as shown |
| `list_signatures` | none | `(Signature & { pngPath })[]`, newest first |
| `add_signature` | `{ name, kind, createdAt, png: number[] }` | `Signature & { pngPath }` |
| `remove_signature` | `{ id }` | none |
| `take_opened_files` | none | `string[]`: files from "Open with". The event `files-opened` says there are new ones |
| `import_signature` | `{ path, clearBackground }` | `{ png: number[], opaque }`. Nothing is saved yet |
| `open_markdown` | `{ path }` | Text and stamp of a Markdown, text or HTML file |
| `save_markdown` | `{ path, text, expected }` | The new stamp. Keeps encoding mark and line ends. Fails with `file_changed` if the stamp on disk is not `expected` |
| `markdown_stamps` | `{ paths }` | Stamps on disk, to notice changes by other programs |
| `markdown_picture`, `markdown_picture_bytes` | document and address | Where a linked picture is, or its bytes for an export |
| `markdown_relative` | document and picture | Address of the picture as seen from the document |
| `export_document` | raw bytes, headers `job-id` and `out-path` | `JobResult`. Only .docx and .html |
| `export_markdown_pdf` | `{ jobId, content, sheet, pageNumbers, outPath }` | `JobResult`. `sheet` in points |
| `open_office` | `{ path }` | The bytes of a Word or PowerPoint file |
| `save_office` | raw bytes, headers `out-path` and `expected` | `{ path, stamp, sizeBytes }`. Without `expected` always a new file. With it, only a file with that stamp is updated |
| `export_office` | raw bytes, headers `job-id` and `out-path` | `JobResult` |
| `export_pages_pdf` | `{ jobId, content, sizes, outPath }` | `JobResult`. One size per page, in points |
| `write_office_draft`, `read_office_draft`, `keep_office_drafts` | id, or the ids that stay | Unsaved work |
| `grid_*` | see `src/lib/grid.ts` | Workbooks stay in Rust. The UI asks for the cells in view and sends one change at a time |
| `print_content`, `print_ready` | none | Only for the hidden print window |

`CompressOptions` = `{ dpi: number | null, quality: number | null, stripMetadata, removeUnused, grayscale }`. `dpi` null keeps the resolution, `quality` null is lossless. Presets exist only in the UI (`src/lib/compress.ts`).

`ImageInfo` = `{ id, page, widthPx, heightPx, format: 'jpg' | 'jp2' | 'png', bytes, duplicate, background }`. `page` is 1-based, the first page it is on. `format` is the file type of the "original" export. `bytes` is the size inside the PDF. `background` = covers at least 85% of the page.

`JobResult` = `{ jobId, outputPaths, outputBytes, durationMs }`. `outputPaths` can differ from the requested name when that was taken (ADR-004).

Progress: long commands emit `job-progress { jobId, progress, label }`.
