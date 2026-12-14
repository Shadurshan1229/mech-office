# MECH Office - Architecture Decision Record

A running log of significant technical decisions. Add an entry whenever a decision affects architecture, stack or approach.

---

## ADR-001 - Tauri 2 instead of Electron

**Date:** 2026-12-14
**Status:** Accepted

**Context:** The app must be fast, small, and run on Windows 11 and macOS. "Not bloated" is the reason it exists.

**Decision:** Tauri 2. Rust core, React UI in the OS webview (WebView2 on Windows, WKWebView on macOS).

**Consequences:** Installers around 10-20 MB plus the PDF engine, instead of about 150 MB for Electron. PDF work runs in Rust, not JS. Webview differences between the two OSes must be tested (ADR-009).

---

## ADR-002 - Offline only, enforced in config

**Date:** 2026-12-14
**Status:** Accepted

**Context:** The whole point is that files never leave the machine.

**Decision:** No network code. No updater plugin, no telemetry, no crash reporting, no CDN fonts or icons. Tauri CSP is `default-src 'self'; img-src 'self' asset: data: blob:`. Capabilities grant no HTTP.

**Consequences:** Updates are manual installs. All fonts and icons are bundled. The launcher's "Network: off by design" line is a real claim, so keep it true.

---

## ADR-003 - PDF engine split

**Date:** 2026-12-14
**Status:** Proposed - confirm in Phase 2 and Phase 3 spikes

**Context:** No single permissive-licence Rust crate does rendering, structure editing and compression well.

**Decision (proposed):**
- **Render + image extraction:** PDFium via `pdfium-render` (BSD/Apache). Dynamic library bundled per OS as a Tauri resource.
- **Structure writes (merge, split, reorder, rotate, stamp):** `lopdf` (MIT) first. Fall back to qpdf (Apache 2) as a sidecar binary if lopdf breaks on real-world files.
- **Compression:** own pipeline in Rust: find image XObjects, decode, downsample with `image`, re-encode JPEG (mozjpeg if it builds on both OSes), write back, drop unused objects.

**Consequences:** The Phase 2 spike must prove PDFium loads on both OSes before any UI depends on it. Update this ADR to Accepted with what actually worked.

---

## ADR-004 - Originals are never modified

**Date:** 2026-12-14
**Status:** Accepted

**Decision:** Every tool writes a new file using the name suffix setting (`{name} - {tool}.pdf`). If the target exists, append ` (2)`, ` (3)`. Writes go to a temp file first, then an atomic rename.

**Consequences:** No "undo after save" needed. Users never lose a source file.

---

## ADR-005 - Suite shell, PDF first

**Date:** 2026-12-14
**Status:** Accepted

**Decision:** One app called MECH Office with a launcher listing suite apps. PDF is the only live app in V1. Notes, Write, Grid and Deck show as NEXT / SOON and are not clickable.

**Consequences:** Shell code (title bar, tabs, status bar, settings, theme) lives in `src/shell/` and must not import from `src/features/pdf/`.

---

## ADR-006 - Figma variables are the token source

**Date:** 2026-12-14
**Status:** Accepted

**Context:** `MECH_DESIGN.md` v1.2 says light-only. The Figma library "MECH Design Factory" has newer tokens with Light and Dark modes, and the MECH Office designs use both.

**Decision:** `design-system/tokens.css` is generated from the Figma variables. It overrides MECH_DESIGN.md where they disagree. Dark mode is supported in this app.

**Consequences:** When tokens change in Figma, re-export and regenerate. Do not hand-edit tokens.css.

---

## ADR-007 - Signatures stay local and get flattened

**Date:** 2026-12-14
**Status:** Accepted

**Decision:** Signatures are transparent PNGs in the app data dir. Placing one stamps it into the output PDF. "Flatten" is on by default so the signature is part of the page content, not a movable annotation.

**Consequences:** This is a visual signature, not a cryptographic digital signature (no certificates). Say so in the Sign tool's help text if asked.

---

## ADR-008 - Licence boundary

**Date:** 2026-12-14
**Status:** Accepted

**Decision:** Only permissive licences in the shipped app (MIT, BSD, Apache 2). No Ghostscript or MuPDF (AGPL).

**Consequences:** Compression ratio may be a bit below Ghostscript's. Acceptable trade-off.

---

## ADR-009 - Two-OS verification

**Date:** 2026-12-14
**Status:** Accepted

**Decision:** A phase is complete only after it runs on Windows 11 and macOS. Platform-specific code goes behind `#[cfg(target_os = ...)]` in Rust or `platform()` checks in the UI, never in scattered conditionals.

---

## ADR-010 - Design deviations from MECH web rules

**Date:** 2026-12-14
**Status:** Accepted

**Decision:**
- PDF pages on the canvas are rendered on pure white (they are paper), with a 1px border. No shadows.
- Page content stays light in dark mode.
- macOS window uses native traffic lights instead of the in-window controls.
- Signature ink colour in the drawing pad is a hardcoded set (navy, black, blue), not tokens, because it is document content.
