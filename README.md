# MECH Office

Offline desktop suite for Windows 11 and macOS. V1 = MECH PDF.

## Start here
1. Unzip this folder where the repo will live (e.g. `D:\STUDIO\mech-office`).
2. Install once per machine: Rust (rustup), Node 20+, and the Tauri 2 prerequisites (WebView2 is already on Windows 11; on macOS, Xcode Command Line Tools).
3. Open Claude Code in this folder and paste `prompts/PHASE_1_PROMPT.md`.

## Run
```
npm ci
npm run setup:pdfium   # once per machine: downloads PDFium, checks its SHA-256
npm run tauri dev
```
Tests: `npm test` and `cargo test` (in `src-tauri`).

## Make an installer
Run on the machine it is for, after the steps above:
```
npm run tauri build
```
- Windows: `src-tauri/target/release/bundle/nsis/MECH Office_<version>_x64-setup.exe`. The first build downloads the installer tools (NSIS, its Tauri helper and Microsoft's WebView2 setup, 4.4 MB). Installing needs no internet on Windows 11, because WebView2 is part of it. Close MECH Office first, the dev copy too: the installer closes any running `mech-office.exe`.
- macOS: `src-tauri/target/release/bundle/dmg/MECH Office_<version>_aarch64.dmg` (Apple silicon).

The builds are not signed with a paid certificate, so the first start may be blocked on a machine other than the one that made them:
- macOS: right-click the app > Open. From macOS 15: start it once, then System Settings > Privacy & Security > Open Anyway.
- Windows: "Windows protected your PC" > More info > Run anyway.

MECH Office appears under "Open with" for PDFs and does not change the default app. To make it the default: Windows Settings > Apps > Default apps, or on macOS Get Info on a PDF > Open with > Change All.

The app icon is drawn by `node scripts/gen-icons.mjs` (on Windows).

## What's here
- `docs/` - governance scaffold (CLAUDE.md, phases, modules, data models, ADRs, tokens, testing)
- `design-system/tokens.css` - generated from the Figma "MECH Design Factory" variables
- `scripts/` - token export + generator (`python3 scripts/gen_tokens.py scripts/tokens.json > design-system/tokens.css`)
- `prompts/` - Claude Code session prompts, one per phase
