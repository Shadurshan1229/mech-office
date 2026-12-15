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

## What's here
- `docs/` - governance scaffold (CLAUDE.md, phases, modules, data models, ADRs, tokens, testing)
- `design-system/tokens.css` - generated from the Figma "MECH Design Factory" variables
- `scripts/` - token export + generator (`python3 scripts/gen_tokens.py scripts/tokens.json > design-system/tokens.css`)
- `prompts/` - Claude Code session prompts, one per phase
