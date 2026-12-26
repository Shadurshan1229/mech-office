# CLAUDE.md - MECH Office

> Read this file at the start of every session before touching any code.
> Check PHASES.md to confirm the active phase before starting work.

Last updated: 2026-12-24

---

## Project Summary

MECH Office is an open source (MIT), single-user desktop app for Windows 11 and macOS. It is a small suite with a home screen: PDF tools, Preview, Markdown, Write (documents), Grid (spreadsheets) and Deck (presentations). PDF tools: merge, organize, split, compress, extract images, images to PDF, PDF to images, and sign with a saved signature. There is no account, no backend and no sync. The only network code is the update check (ADR-012). Files open from disk, the Rust engine does all PDF and spreadsheet work, and every result is written as a new file next to the original. It must feel instant and stay small. Owner: Ajai.

---

## Stack

```
Shell:           Tauri 2 (Rust stable)
UI:              React 19 + TypeScript, Vite
Styling:         Tailwind CSS v4 on top of CSS variables in src/styles/tokens.css
Client state:    Zustand (documents, selection, jobs, UI)
Validation:      Zod (settings, command payloads)
Drag and drop:   @dnd-kit/core + @dnd-kit/sortable (page board, file order)
Icons:           lucide-react (strokeWidth 1.5)
Animation:       Framer Motion (opacity and position only, 80-300 ms)
Markdown:        CodeMirror 6 (editor), marked + dompurify (page), docx (Word), turndown (HTML to Markdown)
Write and Deck:  @docx-editor.dev and @pptx-editor.dev core + react (Apache-2.0, exact versions). Never their paid packages (ADR-021)
Fonts:           Space Grotesk, Poppins, JetBrains Mono - bundled locally via @fontsource packages
Tauri plugins:   dialog, fs, store, opener (reveal in folder), os, single-instance, updater
Rust crates:     pdfium-render, lopdf, image, png, jpeg-encoder, jpeg-decoder, calamine, csv, encoding_rs, ironcalc (Grid), quick-xml, zip, serde, serde_json, thiserror, tokio, uuid
PDF engine:      PDFium dynamic library bundled as a Tauri resource (per OS)
Unit tests:      cargo test (engine), Vitest (TS logic)
Targets:         Windows 11 (WebView2), macOS latest (WKWebView)
Repo:            https://github.com/Shadurshan1229/mech-office
```

Not used, on purpose: Supabase, TanStack Query, React Router (single window, screen state in Zustand), any other HTTP client, Google Fonts CDN, Ghostscript, MuPDF.

---

## Critical Paths

| What | Path |
|---|---|
| Design tokens (generated, do not edit) | `src/styles/tokens.css` (copied from `design-system/tokens.css`) |
| Token rules | `docs/design/DESIGN_TOKENS.md` |
| UI entry | `src/main.tsx` |
| Rust entry | `src-tauri/src/lib.rs` |
| Tauri config + CSP | `src-tauri/tauri.conf.json` |
| Capabilities | `src-tauri/capabilities/default.json` |
| PDF engine | `src-tauri/src/engine/` |
| Tauri commands | `src-tauri/src/commands/` |
| Typed command wrappers (UI side) | `src/lib/engine.ts` |
| Figma | see `docs/design/DESIGN_TOKENS.md` |

No `.env` files. This app has no secrets.

---

## Standing Rules

### Session discipline
- Read this file at the start of every session, no exceptions
- Check `PHASES.md` to confirm the active phase before touching any file
- Never start the next phase without explicit instruction from Ajai
- Commit to git after each completed module within a phase

### Token efficiency
- Only read the files listed at the top of the session prompt - do not crawl the repo
- When implementing a feature, read only the files directly relevant to that feature
- Do not re-read files already loaded earlier in the same session
- If context is running low, stop, commit what is done, and flag it - do not squeeze more in
- Write one module at a time and confirm it works before moving to the next

### Design system
- Always use tokens from `src/styles/tokens.css` - never hardcode hex values or spacing
- Orange (`--bg-signal`, #FF5B24) is signal-only - one Signal button per screen, never decorative fill
- Zero border radius on all components (toggle track is the only exception)
- No shadows anywhere - depth through border and background contrast only
- Never use one-side accent borders (left-bar active indicators). Selected = full border + subtle fill
- Radios and checkboxes are square
- Every number shown as data uses JetBrains Mono
- Match the Figma screens; when Figma and this file disagree, ask

### Data and state
- Settings writes: update Zustand first, persist via store plugin, revert and show the error on failure
- Never put secrets or keys in the repo. The private update key stays with Ajai and in GitHub secrets (RELEASING.md)

---

## Project Rules

### Offline and privacy (ADR-002, ADR-012)
- No network requests except the update check in `src-tauri/src/updates.rs`. No fetch to remote URLs, no CDN assets, no analytics
- Links from documents go through `askLink` (`store/ui.ts`): the user sees the address and agrees, then the system's browser opens it (ADR-022)
- Tauri CSP stays `default-src 'self'`; do not loosen it
- Capabilities: only the fs scopes and plugins listed in the stack. No `http` plugin

### Files (ADR-004)
- Never modify, move or delete a user's original file. One exception: Save in the Markdown app writes to the opened file (ADR-017). Write, Grid and Deck save to a copy of their own (ADR-021)
- Write outputs to a temp file, then atomic rename to the final name
- Name collisions get ` (2)`, ` (3)` - never overwrite

### Engine boundary
- All PDF parsing, rendering and writing happens in Rust. The UI never reads PDF bytes
- Every engine function returns `Result<_, EngineError>` with a human-readable message; never `unwrap()` on file data
- Long operations run off the main thread and emit `job-progress` events
- Rendered pages and thumbnails go to the temp cache and load in the UI via the asset protocol, not base64 over IPC

### Cross-platform (ADR-009)
- Windows: custom title bar, `decorations: false`, drag region on the title bar
- macOS: `titleBarStyle: "Overlay"`, native traffic lights. App icon and title are centred in the title bar (differs from Figma, decided after testing on macOS); at least 76 px stays clear on the left
- Platform branches live in one place each (`src/shell/platform.ts`, `#[cfg]` in Rust)
- Use Tauri path APIs for app data and temp dirs; never hardcode paths
- Shortcuts: Ctrl on Windows, Cmd on macOS

### Suite boundary (ADR-005)
- `src/shell/` must not import from `src/features/*`
- Write, Grid and Deck share `src/features/office/` and `src/store/office.ts`. They do not import from each other

---

## Folder Structure

```
src/
  main.tsx
  App.tsx                 - screen switch: home | launcher (PDF) | workspace | images | markdown | settings
  shell/                  - title bar, toolbar + tabs, status bar, theme, platform.ts
  features/
    home/                 - start screen of the suite
    launcher/             - the PDF app's page, suite list
    pdf/
      workspace/          - tool rail, thumbnails, canvas, inspector frame
      tools/
        merge-organize/
        split/
        compress/
        extract-images/
        images-convert/
        sign/
      done/               - shared result panel
    markdown/             - Markdown app: editor, exports, print page (print.html), ADR-017
    office/               - shared by Write, Grid and Deck: bar, tabs, menus, find, export window, ADR-021
    write/                - documents (.docx)
    grid/                 - spreadsheets (.xlsx), draws what Rust calculates
    deck/                 - presentations (.pptx), own chart drawing (charts.ts)
    settings/
    preview/              - MECH Office Preview: own window and entry (preview.html), ADR-014
  components/             - MECH primitives: Button, Checkbox, Radio, Segmented, Field, Badge, IconBox
  store/                  - Zustand: settings, documents, jobs, ui
  lib/                    - engine.ts (typed invoke wrappers), format.ts (bytes, dates)
  styles/                 - tokens.css, globals.css, fonts.css
  types/
src-tauri/
  src/
    lib.rs
    commands/             - thin #[tauri::command] layer
    engine/               - render.rs, structure.rs, compress/, images.rs, stamp.rs, error.rs
    jobs.rs
    markdown.rs           - open, save and export of the Markdown app
    office.rs             - open, save, drafts and PDF of Write and Deck
    grid/                 - workbooks of Grid: IronCalc, reading, saving, export
    print.rs              - page to PDF through the system web view
  resources/pdfium/       - per-OS PDFium library
  tests/fixtures/
design-system/tokens.css  - generated from Figma, source copy
docs/
```

---

## Doc Index

| File | Path | Purpose |
|---|---|---|
| Module Registry | `docs/spec/MODULES.md` | All modules with status and phase |
| Data Models | `docs/spec/DATA_MODELS.md` | Settings, signatures, page plan, jobs, Rust command contracts |
| Phase Plan | `docs/build/PHASES.md` | What to build and in what order |
| Design Tokens | `docs/design/DESIGN_TOKENS.md` | Token usage, Figma links, hard visual rules |
| Decision Log | `docs/decisions/ADR.md` | Architecture decisions and rationale |
| Testing | `docs/testing/TESTING.md` | Fixtures and test approach per module |

---

## Session Prompt Format

Every Claude Code session prompt starts with:

```
Read these files before writing any code:
- docs/build/CLAUDE.md
- docs/spec/MODULES.md
- docs/build/PHASES.md

[Task description for this session]
```

---

## Contacts and Context

- Lead: Ajai (Shadurshan S.) - THE MECH STUDIO
- Design: Ajai designs screens in Figma. Claude Code implements from final Figma designs
- Figma source: MECH Design Factory, page "T · MECH Office"
- TickTick board: TBD
