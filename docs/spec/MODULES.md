# MECH Office - Module Registry

Last updated: 2026-12-14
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
| Launcher | COMPLETE | 1 | App shell | Suite list, drop zone, tool grid, recent files, weekly stats |
| Settings store | COMPLETE | 1 | - | `tauri-plugin-store`, JSON in app data dir |
| Settings screen | PLANNED | 8 | Settings store | General, Appearance, Signatures, Defaults, Shortcuts, Privacy, About |
| Recent files | COMPLETE | 2 | Settings store | Local list, max 20, clearable |
| Job runner | IN PROGRESS | 2 | Engine | In use by merge, organize, extract and split (Windows 11), macOS check pending. Runs Rust ops off the UI thread, reports progress events, never overwrites originals |

### PDF engine (Rust, `src-tauri/src/engine/`)

| Module | Status | Phase | Depends On | Notes |
|---|---|---|---|---|
| Engine spike | COMPLETE | 2 | - | Prove PDFium loads on both OSes, render a page to PNG, read page count |
| Render | COMPLETE | 2 | Engine spike | Page bitmaps + thumbnails, cached in temp dir |
| Structure ops | IN PROGRESS | 3 | Engine spike | Built and tested on Windows 11, macOS check pending. Merge, split, reorder, rotate, delete, extract pages |
| Compress | PLANNED | 4 | Structure ops | Image downsample + re-encode, strip metadata, drop unused objects |
| Images | PLANNED | 5 | Render | Extract embedded images, images to PDF, PDF to images |
| Stamp | PLANNED | 6 | Structure ops | Place PNG (signature) on a page at given rect, flatten |

### PDF tools (UI, `src/features/pdf/`)

| Module | Status | Phase | Depends On | Notes |
|---|---|---|---|---|
| Viewer workspace | COMPLETE | 2 | Render | Tool rail, thumbnails, canvas, inspector, zoom, page nav |
| Merge & Organize | IN PROGRESS | 3 | Structure ops | Built and tested on Windows 11, macOS check pending. Page board, multi-select, floating selection bar, file order list |
| Split | IN PROGRESS | 3 | Structure ops | Built and tested on Windows 11, macOS check pending. Ranges / Every N / Each page, cut markers |
| Compress | PLANNED | 4 | Compress | Presets Light / Balanced / Strong, estimate, done state |
| Extract images | PLANNED | 5 | Images | Grid, select, format, filters, destination |
| Images to PDF / PDF to images | PLANNED | 5 | Images | Launcher tools, no dedicated screen in V1 Figma yet |
| Sign | PLANNED | 6 | Stamp | Signature library, draw / type / import, place, date, flatten |
| Done state | PLANNED | 4 | Job runner | Shared result panel: size, saved-as, reveal, chain next tool |
| Packaging | PLANNED | 7 | All above | Windows installer + macOS .dmg, "Open with" file association for .pdf |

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
| Notes, Write, Grid, Deck apps | DEFERRED | After PDF V1 | Suite entries show NEXT / SOON in the launcher |

---

## Notes
- The Rust engine owns all PDF reading and writing. The React UI never parses PDF bytes.
- Every tool writes a new file. Originals are never modified (ADR-004).
- "COMPLETE" means verified on both Windows 11 and macOS, not one.
