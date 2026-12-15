# MECH Office - Testing Approach

Last updated: 2026-12-14

---

## Philosophy

The engine is where files can get damaged, so it gets automated tests. The UI is tested by hand on both machines. Every output is checked by opening it in another reader, not just our own viewer.

---

## Coverage Goals by Module

| Module | Approach | Priority |
|---|---|---|
| Engine: structure ops | Rust unit tests (`cargo test`) against fixtures; assert page count, order, rotation | High |
| Engine: compress | Rust tests: output smaller, page count same, text still extractable | High |
| Engine: images | Rust tests: count, dimensions, Original export byte-match | High |
| Engine: stamp | Rust test: output opens, page count same, image XObject present on target page | High |
| Settings store | Vitest: defaults, Zod fallback on corrupt JSON | Medium |
| Page plan logic (reorder / select / split ranges) | Vitest | Medium |
| UI screens | Manual on both OSes against Figma | Medium |
| Packaging | Manual fresh install, network disabled | High (Phase 7) |

---

## Fixtures (`src-tauri/tests/fixtures/`)

- `text-12p.pdf` - plain text, 12 pages
- `scan-4p.pdf` - large scanned images
- `mixed-images.pdf` - JPG + PNG + duplicates + tiny icons
- `encrypted.pdf` - password protected (must fail clearly, not crash)
- `forms.pdf` - AcroForm fields, bookmarks, links, an attachment, attributes inherited from a nested page tree
- `broken-xref.pdf` - damaged file (must fail clearly)

Keep fixtures small (under 5 MB total) and non-personal.

---

## Test Environment

- Windows 11 machine (WebView2)
- macOS latest (WKWebView)
- Cross-check outputs in: Adobe Acrobat Reader, macOS Preview, Chrome PDF viewer

---

## Known Gaps

- No automated UI tests in V1 (Playwright for Tauri deferred)
- No visual diffing of rendered pages; compression quality is checked by eye
