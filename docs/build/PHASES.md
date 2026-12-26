# MECH Office - Phase Plan

Last updated: 2026-12-23
Current phase: none open. Phases 1-18 are complete. Version 0.4.1 is published, 0.5.1 (Write, Grid, Deck, links) comes next. 0.5.0 was built but never published.

Rule: a phase is complete only when it runs on BOTH Windows 11 and macOS (ADR-009).

---

## Phase 1 - Project Init + Shell

**Goal:** The app opens on both machines with the MECH shell and a static launcher. No PDF code.

**Tasks:**
- [x] `npm create tauri-app@latest` -> React + TypeScript + Vite, Tauri 2
- [x] Install UI deps from CLAUDE.md stack list
- [x] Folder structure per CLAUDE.md
- [x] Copy `design-system/tokens.css` to `src/styles/tokens.css`, wire Tailwind v4 theme to the CSS variables
- [x] Bundle fonts locally via `@fontsource` packages (Space Grotesk, Poppins, JetBrains Mono). No Google Fonts CDN
- [x] Theme switch: `data-theme` on `<html>`, follows OS when set to System
- [x] Window chrome: Windows = `decorations: false` + custom title bar (min / max / close, drag region). macOS = `titleBarStyle: "Overlay"` + native traffic lights, centred icon and title
- [x] Title bar shows file name + `LOCAL · OFFLINE` chip; status bar component
- [x] Static Launcher screen matching Figma "PDF / Launcher - Desktop" (tiles not wired yet)
- [x] Settings store via `tauri-plugin-store` with Zod-validated defaults
- [x] Tauri CSP locked to self only, no `http`/`https` in capabilities (ADR-002)

**Completion criteria:** `npm run tauri dev` opens the launcher on Windows 11 and macOS. Light and dark both match Figma. Window drag, minimise, maximise and close work. No console errors.

---

## Phase 2 - Engine spike + Viewer

**Goal:** Open a real PDF and see its pages.

**Tasks:**
- [x] Spike: load PDFium via `pdfium-render` on both OSes, bundle the dynamic library as a Tauri resource. Record result in ADR-003
- [x] `open_pdf`, `render_page`, `render_thumbs`, `close_pdf` commands
- [x] Open via drop zone, Open file dialog (`tauri-plugin-dialog`), and Ctrl/Cmd O
- [x] Workspace layout: tool rail, thumbnails column, canvas with zoom + page nav, empty inspector
- [x] Doc tabs in toolbar, multiple files open
- [x] Recent files list updates on open
- [x] Job runner skeleton + `job-progress` events

**Completion criteria:** A 50-page PDF opens in under 1 s to first page on both machines. Thumbnails stream in. Scrolling and zoom feel instant.

---

## Phase 3 - Merge, Organize, Split

**Goal:** Restructure PDFs without leaving the app.

**Tasks:**
- [x] Pick the write library for structure ops (lopdf vs qpdf). Record in ADR-003
- [x] Page board with drag reorder (@dnd-kit), multi-select, rotate, duplicate, extract, delete
- [x] Merge: add files, file order list, tag A/B per file, output name
- [x] Split: ranges / every N / each page, cut markers on the board
- [x] `write_page_plan`, `split_pdf`
- [x] Outputs never overwrite the source (ADR-004)

**Completion criteria:** Merging 3 files, reordering pages and splitting by ranges produce files that open cleanly in Acrobat, macOS Preview and Chrome.

---

## Phase 4 - Compress + Done state

**Goal:** Shrink a PDF and see the saving.

**Tasks:**
- [x] Presets: Light (lossless cleanup), Balanced (150 DPI, JPEG 80), Strong (96 DPI, JPEG 60)
- [x] `estimate_compress` (sample-based) shown before running
- [x] `compress_pdf` with progress
- [x] Advanced: DPI, JPEG quality, strip metadata, remove unused objects, grayscale
- [x] Shared Done panel: size before/after, saved-as, Reveal in folder (`tauri-plugin-opener`), Open, chain another tool
- [x] Weekly "saved by compress" counter on the launcher (removed in Phase 12)

**Completion criteria:** A scan-heavy 18 MB PDF drops at least 60% on Balanced with readable text. If a result is bigger than the input, keep the original and say so.

---

## Phase 5 - Images

**Goal:** Get images out of PDFs and into PDFs.

**Tasks:**
- [x] `list_images` with min-size and duplicate filters
- [x] Extract images screen: grid, select, format Original / PNG / JPG, destination, naming template
- [x] Images to PDF (JPG, PNG; HEIC on macOS through the system's `sips`)
- [x] PDF to images (per page, PNG or JPG, DPI choice)

**Completion criteria:** "Original" export is byte-identical to the embedded stream where the format allows.

---

## Phase 6 - Sign

**Goal:** Sign a PDF with a saved signature in under 10 seconds.

**Tasks:**
- [x] Signature library in app data dir (index + PNGs)
- [x] New signature modal: Draw (ink colour, weight, undo, clear), Type, Import PNG or JPG
- [x] Place on page: drag, resize with handles, aspect lock, optional date beside it
- [x] `stamp_images` with flatten
- [x] "Same spot on every page" option

**Completion criteria:** Signed file opens in Acrobat and Preview with the signature in the right place and not selectable as a separate object when flattened.

---

## Phase 7 - Packaging

**Goal:** Install it like a normal app on both machines.

**Tasks:**
- [x] Windows: NSIS installer, WebView2 bootstrapper set to embed (offline install)
- [x] macOS: `.dmg`, Apple silicon only (Ajai, 2026-12-15)
- [x] File association for `.pdf` ("Open with MECH Office")
- [x] App icon from the MECH App Icon "Key" style
- [x] Note in README: unsigned builds need right-click > Open on macOS first launch

**Completion criteria:** Fresh install on both machines with no internet works end to end.

---

## Phase 8 - Settings screen + polish

**Tasks:**
- [x] Settings screen per Figma "Office / Settings - Desktop"
- [x] Keyboard shortcuts per launcher tiles (M, S, O, X, C, G, I, P, J). E, W and L wait for their tools (V2)
- [x] Empty, error and missing-file states

---

## Phase 9 - Open source

**Tasks:**
- [x] MIT licence, public README, notices for every bundled library
- [x] Automatic checks on Windows and macOS for every push and pull request
- [x] Make the repository public, with its history as it is (Ajai, 2026-12-16)

---

## Phase 10 - Updates

**Tasks:**
- [x] Check on start, "Update now" bar, switch in Settings (ADR-012)
- [x] Release builds for both systems from one tag (RELEASING.md)
- [x] Private update key and password in GitHub secrets (Ajai, 2026-12-16)
- [x] Public part of the key in `tauri.conf.json`
- [x] First public release: 0.2.0, both installers tried by Ajai (2026-12-16)
- [x] An installed 0.2.0 updates itself to 0.2.1 on Windows 11 (Ajai, 2026-12-16)
- [x] The same on macOS (Ajai, 2026-12-16)

**Completion criteria:** An installed copy updates itself to the next release on Windows 11 and macOS.

---

## Phase 11 - MECH Office Preview

**Goal:** Look at a file without opening the full app.

**Decided (Ajai, 2026-12-16):** a small window first. Same program, same on both systems, with "Open in MECH Office". PDF, Excel, CSV and images. Space key in Explorer, Explorer's preview pane and Quick Look come later, if at all.

**Tasks:**
- [x] Read Excel, OpenDocument and CSV files in Rust, with number and date formats (`src-tauri/src/sheets/`)
- [x] One small window per file, without loading the app (`src-tauri/src/windows.rs`, `preview.html`)
- [x] PDF, spreadsheet and image views (`src/features/preview/`)
- [x] "Open in MECH Office" for PDFs and images. Spreadsheets have no app to open in yet
- [x] "Open with" for the new file types on both systems, never as the default
- [x] Setting: files from Explorer or Finder open in Preview or in MECH Office
- [x] Tested on Windows 11
- [x] Tested on macOS (Ajai, 2026-12-16)

**Measured (Windows, release build), from start to content:** PDF 0.5 s, small Excel file 0.4 s, CSV with 200,000 rows 0.5 s, Excel file with 100,000 rows (49 MB, uncompressed) 1.2 s. With the program already running: 0.2 s, large Excel file 0.65 s.

**Not shown:** charts, pictures, colours, merged cells, filters and frozen rows. Password-protected files get a clear message.

**Completion criteria:** A double-clicked or right-clicked file shows in the preview window on Windows 11 and macOS.

---

## Phase 12 - Suite home (0.2.1)

**Goal:** MECH Office opens as a suite, not as a PDF app. Asked for by Ajai, 2026-12-16.

**Tasks:**
- [x] Home screen as the start screen: apps, open or drop, quick tools, recent PDFs (ADR-015)
- [x] Preview as an app of its own in the suite. Spreadsheets open from inside the app
- [x] Status bar: open files, where results are saved, page, version. No more "READY", "V1" or "NO UPLOAD"
- [x] Version and BETA instead of the engine and network card
- [x] Weekly counter removed, with its data
- [x] New icon: the MECH mark
- [x] Update card and window with the version, what is new and the progress
- [x] Tested on Windows 11
- [x] Tested on macOS (Ajai, 2026-12-16)

**Completion criteria:** 0.2.1 starts on the home screen on Windows 11 and macOS, and an installed 0.2.0 updates to it.

---

## Phase 13 - PowerPoint, Markdown and code preview

**Goal:** Preview shows the other files people get. Asked for by Ajai, 2026-12-16.

**Tasks:**
- [x] PowerPoint: .pptx, .pptm, .ppsx (ADR-016). Old .ppt files get a clear message
- [x] Markdown as a formatted page: contents, tables, task lists, GitHub notes, coloured code with a copy button, pictures beside the file
- [x] Code and text in colour with line numbers, line wrapping, readable JSON
- [x] "Open with" for the new types on both systems, never as the default
- [x] Tested on Windows 11
- [x] Tested on macOS (Ajai, 2026-12-21)

**Not shown:** animations, videos and speaker notes of slides, online pictures, Mermaid diagrams and formulas in Markdown.

**Completion criteria:** The new types open in the preview window on Windows 11 and macOS.

---

## Phase 14 - Markdown app (COMPLETE)

**Goal:** Write Markdown with a live preview and save it as PDF, Word or HTML. Takes the place of Notes in the suite (ADR-017).

**Step 1 - Trial of the PDF output**
- [x] Print a test page to a PDF without a dialog: WebView2 `PrintToPdf` on Windows, `WKWebView` on macOS
- [x] Check on both: A4 pages, page breaks, selectable text, no empty pages
- [x] Not needed: if macOS cannot do it reliably, use its print window, where people choose "Save as PDF"
- [x] Record the result in ADR-017

**Step 2 - Editor**
- [x] "Markdown" replaces Notes on the home screen. New, open, drop a file
- [x] Text on the left, page on the right. Views: Write, Both, Read
- [x] Scrolling moves both sides. Find and replace, undo, word count
- [x] Buttons and shortcuts for bold, italic, heading, list, task, link, table, code and picture
- [x] Several documents in tabs

**Step 3 - Saving**
- [x] Save and Save as. Save writes to the opened file (ADR-017)
- [x] Warn before closing with unsaved changes. Get unsaved text back after a crash
- [x] Notice when another program changed the file, and ask

**Step 4 - Export**
- [x] PDF: A4 or Letter, margins, page numbers if step 1 allows them
- [x] Word: real headings, lists, tables, pictures and links, so it can be edited further
- [x] HTML: one file with its styles and pictures inside
- [x] The usual done panel. A PDF can go straight to the PDF tools

**Step 5 - HTML to Markdown**
- [x] Open an .html file, or paste from a web page, and get clean Markdown

**Step 6 - Finish**
- [x] "Edit" button in the Markdown preview
- [x] Tested on Windows 11
- [x] Tested on macOS (Ajai, 2026-12-21)

**Not in this phase:** editing HTML with its own design, Mermaid diagrams, formulas, text compare, JSON tools, sync, opening Word files.

**Completion criteria:** On Windows 11 and macOS: a document with headings, a table, code and a picture is written, saved, opened again, and exported to PDF, Word and HTML. Each result opens without errors in another program.

---

## Phase 15 - Word files in Preview (COMPLETE)

**Goal:** Look at a Word file without Word, in MECH Office Preview (ADR-019).

- [x] Trial of the library on sample documents, compared with LibreOffice
- [x] Pages with headings, lists, tables, pictures, headers, footers and footnotes. Real page numbers
- [x] Pages start where Word started them when it saved the file. Portrait and landscape in one document
- [x] Wide pages fit the window. Links inside the document work, other addresses are copied
- [x] Clear messages for old .doc files, files with a password and damaged files
- [x] DOC icon and "Open with" for .docx, .docm and .dotx on both systems
- [x] Tested on Windows 11
- [x] Tested on macOS (Ajai, 2026-12-23)

**Not in this phase:** editing, comments and tracked changes in the margin (the page shows the text with all changes accepted), .odt, .rtf, fonts stored inside the file.

**Completion criteria:** On Windows 11 and macOS: a document with headings, a table, a picture and page numbers opens from "Open with" and looks close to Word.

---

## Phase 16 - Write (COMPLETE)

**Goal:** Edit Word files without Word (ADR-021).

- [x] New, open, tabs, save to a copy, unsaved work comes back after a crash
- [x] Text, paragraph and table tools, pictures, links, lists, headers, footers, footnotes, contents, page setup
- [x] Outline, find and replace, word count
- [x] Export to PDF and Markdown
- [x] Tested on Windows 11
- [x] Tested on macOS (Ajai, 2026-12-24)

## Phase 17 - Grid (COMPLETE)

**Goal:** Edit Excel files without Excel (ADR-021).

- [x] New, open (.xlsx and similar, .csv), tabs, save to a copy as .xlsx
- [x] Cells, formulas, formats, borders, merged cells, rows and columns, frozen parts, sorting, fill, sheets
- [x] Sum, average and count of the selection
- [x] A message names what a file has and the copy will not have
- [x] Export to PDF and CSV
- [x] Tested on Windows 11
- [x] Tested on macOS (Ajai, 2026-12-24)

## Phase 18 - Deck (COMPLETE)

**Goal:** Edit and show PowerPoint files without PowerPoint (ADR-021).

- [x] New, open, tabs, save to a copy
- [x] Slides, layouts, text, shapes, lines, pictures, tables, charts, transitions, notes
- [x] Show on the full screen, find and replace
- [x] Export to PDF
- [x] Tested on Windows 11
- [x] Tested on macOS (Ajai, 2026-12-24)

**Completion criteria for 16-18:** On Windows 11 and macOS: a file from Office is opened, changed, saved as a copy, exported to PDF, and the copy opens in another program. The first file is unchanged.

---

## Deferred / V2

- Edit / annotate (overlays only), Watermark, Page numbers, Protect / unlock, Strip metadata as its own tool
- V3: OCR (Tesseract), true redaction, batch jobs, watch folder
- Write: comments in the margin, .odt, .rtf. Grid: charts, filters, .ods. Deck: ready-made themes
- Markdown app, later: text compare, JSON tools, Mermaid diagrams, formulas
