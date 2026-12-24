# MECH Office - Module Registry

Last updated: 2026-12-15
Stack: Desktop app - Tauri 2 (Rust core) + React/Vite UI. Windows 11 + macOS.

## Module Status Key
- PLANNED - not started
- IN PROGRESS - active development
- COMPLETE - built and tested on both Windows 11 and macOS
- DEFERRED - out of scope for current version

---

## Modules

### Shell (suite level)

| Module | Status | Phase | Depends On | Notes |
|---|---|---|---|---|
| App shell | COMPLETE | 1 | - | Window, custom title bar (Windows), native traffic lights (macOS), toolbar with doc tabs, status bar |
| Theme | COMPLETE | 1 | App shell | Light / Dark / System via `data-theme`, tokens from `design-system/tokens.css` |
| Home | COMPLETE | 12 | App shell | Start screen: apps, drop zone, quick tools, recent files, update card |
| Launcher | COMPLETE | 1 | App shell | The PDF app: suite list, drop zone, tool grid, recent files, version |
| Settings store | COMPLETE | 1 | - | `tauri-plugin-store`, JSON in app data dir |
| Settings screen | COMPLETE | 8 | Settings store | General, Appearance, Signatures, Defaults, Shortcuts, Privacy, About |
| Updates | COMPLETE | 10 | Settings store, GitHub releases | `updates.rs`, `store/updates.ts`, `UpdatePanel`, text from `CHANGELOG.md` |
| Recent files | COMPLETE | 2 | Settings store | Local list, max 20, clearable |
| Job runner | COMPLETE | 2 | Engine | In use by merge, organize, extract and split. Runs Rust ops off the UI thread, reports progress events, never overwrites originals |

### PDF engine (Rust, `src-tauri/src/engine/`)

| Module | Status | Phase | Depends On | Notes |
|---|---|---|---|---|
| Engine spike | COMPLETE | 2 | - | Prove PDFium loads on both OSes, render a page to PNG, read page count |
| Render | COMPLETE | 2 | Engine spike | Page bitmaps + thumbnails, cached in temp dir |
| Structure ops | COMPLETE | 3 | Engine spike | Merge, split, reorder, rotate, delete, extract pages |
| Compress | COMPLETE | 4 | Structure ops | Image downsample + re-encode, strip metadata, drop unused objects |
| Images | COMPLETE | 5 | Render | Extract embedded images, images to PDF, PDF to images |
| Stamp | COMPLETE | 6 | Structure ops | Place PNG (signature) on a page at given rect, flatten |

### PDF tools (UI, `src/features/pdf/`)

| Module | Status | Phase | Depends On | Notes |
|---|---|---|---|---|
| Viewer workspace | COMPLETE | 2 | Render | Tool rail, thumbnails, canvas, inspector, zoom, page nav |
| Merge & Organize | COMPLETE | 3 | Structure ops | Page board, multi-select, floating selection bar, file order list |
| Split | COMPLETE | 3 | Structure ops | Ranges / Every N / Each page, cut markers |
| Compress | COMPLETE | 4 | Compress | Presets Light / Balanced / Strong, estimate, done state |
| Extract images | COMPLETE | 5 | Images | Grid, select, format, filters, destination |
| Images to PDF / PDF to images | COMPLETE | 5 | Images | Not in Figma: built from the existing layouts. Images to PDF has its own tab, PDF to images is in the tool rail |
| Sign | COMPLETE | 6 | Stamp | Signature library, draw / type / import, place, date, flatten |
| Done state | COMPLETE | 4 | Job runner | Shared result panel: size, saved-as, reveal, chain next tool |
| Preview window | COMPLETE | 11 | Workspace, Packaging | PDF, Word, Excel, OpenDocument, CSV, images, PowerPoint, Markdown, code and text. |
| Packaging | COMPLETE | 7 | All above | Windows installer + macOS .dmg, "Open with" for the types that the app opens, an icon per type (ADR-018) |

### Markdown app (UI, `src/features/markdown/`)

| Module | Status | Phase | Depends On | Notes |
|---|---|---|---|---|
| Editor and live page | COMPLETE | 14 | Preview window | CodeMirror in a shadow root, format buttons, shared scrolling. |
| Saving and drafts | COMPLETE | 14 | Settings store | `store/markdown.ts`, `markdown.rs`. Save, conflicts, text kept after a crash |
| Export | COMPLETE | 14 | Job runner | PDF by the system web view (`print.rs`), Word (`toWord.ts`), HTML in one file |
| HTML to Markdown | COMPLETE | 14 | Editor | From a file or the clipboard (`fromHtml.ts`) |

### Write, Grid, Deck (ADR-021)

| Module | Status | Phase | Depends on | Notes |
|---|---|---|---|---|
| Shared base | IN PROGRESS | 16 | Settings store | `store/office.ts`, `features/office/`, `office.rs`. Tabs, saving to a copy, drafts, export window |
| Write | IN PROGRESS | 16 | Shared base | `features/write/`. Documents, export to PDF and Markdown |
| Grid | IN PROGRESS | 17 | Shared base | `features/grid/`, `src-tauri/src/grid/`. Workbooks, export to PDF and CSV |
| Deck | IN PROGRESS | 18 | Shared base | `features/deck/`. Presentations, full screen show, export to PDF |

### Deferred

| Module | Status | Phase | Notes |
|---|---|---|---|
| Edit / annotate (text, shapes, whiteout) | DEFERRED | V2 | Overlays only, no in-place text editing |
| Watermark | DEFERRED | V2 | Text or logo stamp |
| Page numbers | DEFERRED | V2 | |
| Protect / unlock | DEFERRED | V2 | qpdf encryption |
| OCR | DEFERRED | V3 | Tesseract, offline |
| True redaction | DEFERRED | V3 | Must remove content, not cover it |
| Batch jobs / watch folder | DEFERRED | V3 | |

---

## Notes
- The Rust engine owns all PDF reading and writing. The React UI never parses PDF bytes.
- Every tool writes a new file. Originals are never modified (ADR-004). The one exception is Save in the Markdown app (ADR-017). Write, Grid and Deck save to a copy (ADR-021).
- "COMPLETE" means verified on both Windows 11 and macOS, not one.
