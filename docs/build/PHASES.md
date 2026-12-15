# MECH Office - Phase Plan

Last updated: 2026-12-15
Current phase: Phase 1 complete (Windows 11 + macOS, 2026-12-15). Phase 2 built and tested on Windows 11, macOS check pending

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
- [ ] Spike (Windows done, macOS pending): load PDFium via `pdfium-render` on both OSes, bundle the dynamic library as a Tauri resource. Record result in ADR-003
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
- [ ] Pick the write library for structure ops (lopdf vs qpdf). Record in ADR-003
- [ ] Page board with drag reorder (@dnd-kit), multi-select, rotate, duplicate, extract, delete
- [ ] Merge: add files, file order list, tag A/B per file, output name
- [ ] Split: ranges / every N / each page, cut markers on the board
- [ ] `write_page_plan`, `split_pdf`
- [ ] Outputs never overwrite the source (ADR-004)

**Completion criteria:** Merging 3 files, reordering pages and splitting by ranges produce files that open cleanly in Acrobat, macOS Preview and Chrome.

---

## Phase 4 - Compress + Done state

**Goal:** Shrink a PDF and see the saving.

**Tasks:**
- [ ] Presets: Light (lossless cleanup), Balanced (150 DPI, JPEG 80), Strong (96 DPI, JPEG 60)
- [ ] `estimate_compress` (sample-based) shown before running
- [ ] `compress_pdf` with progress
- [ ] Advanced: DPI, JPEG quality, strip metadata, remove unused objects, grayscale
- [ ] Shared Done panel: size before/after, saved-as, Reveal in folder (`tauri-plugin-opener`), Open, chain another tool
- [ ] Weekly "saved by compress" counter on the launcher

**Completion criteria:** A scan-heavy 18 MB PDF drops at least 60% on Balanced with readable text. If a result is bigger than the input, keep the original and say so.

---

## Phase 5 - Images

**Goal:** Get images out of PDFs and into PDFs.

**Tasks:**
- [ ] `list_images` with min-size and duplicate filters
- [ ] Extract images screen: grid, select, format Original / PNG / JPG, destination, naming template
- [ ] Images to PDF (JPG, PNG; HEIC on macOS only if native decode is available)
- [ ] PDF to images (per page, PNG or JPG, DPI choice)

**Completion criteria:** "Original" export is byte-identical to the embedded stream where the format allows.

---

## Phase 6 - Sign

**Goal:** Sign a PDF with a saved signature in under 10 seconds.

**Tasks:**
- [ ] Signature library in app data dir (index + PNGs)
- [ ] New signature modal: Draw (ink colour, weight, undo, clear), Type, Import PNG
- [ ] Place on page: drag, resize with handles, aspect lock, optional date beside it
- [ ] `stamp_image` with flatten
- [ ] "Same spot on every page" option

**Completion criteria:** Signed file opens in Acrobat and Preview with the signature in the right place and not selectable as a separate object when flattened.

---

## Phase 7 - Packaging

**Goal:** Install it like a normal app on both machines.

**Tasks:**
- [ ] Windows: NSIS installer, WebView2 bootstrapper set to embed (offline install)
- [ ] macOS: `.dmg`, universal (Apple Silicon + Intel) if both are needed
- [ ] File association for `.pdf` ("Open with MECH Office")
- [ ] App icon from the MECH App Icon "Key" style
- [ ] Note in README: unsigned builds need right-click > Open on macOS first launch

**Completion criteria:** Fresh install on both machines with no internet works end to end.

---

## Phase 8 - Settings screen + polish

**Tasks:**
- [ ] Settings screen per Figma "Office / Settings - Desktop"
- [ ] Keyboard shortcuts per launcher tiles (M, S, O, X, C, G, E, W, I, P, J, L)
- [ ] Empty, error and missing-file states

---

## Deferred / V2

- Edit / annotate (overlays only), Watermark, Page numbers, Protect / unlock, Strip metadata as its own tool
- V3: OCR (Tesseract), true redaction, batch jobs, watch folder
- Suite apps: Notes next, then Write, Grid, Deck
