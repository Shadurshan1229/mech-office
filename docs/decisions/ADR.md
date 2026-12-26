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
**Status:** Accepted, except for the update check (ADR-012)

**Context:** The whole point is that files never leave the machine.

**Decision:** No network code. No updater plugin, no telemetry, no crash reporting, no CDN fonts or icons. Tauri CSP is `default-src 'self'; img-src 'self' asset: data: blob:`. Capabilities grant no HTTP.

**Consequences:** Updates are manual installs. All fonts and icons are bundled. The launcher's "Network: off by design" line is a real claim, so keep it true.

---

## ADR-003 - PDF engine split

**Date:** 2026-12-14
**Status:** Render part accepted (Windows 11 + macOS). Structure writes: lopdf accepted (Windows 11 + macOS). Compression accepted (Windows 11 + macOS)

**Context:** No single permissive-licence Rust crate does rendering, structure editing and compression well.

**Decision (proposed):**
- **Render + image extraction:** PDFium via `pdfium-render` (BSD/Apache). Dynamic library bundled per OS as a Tauri resource.
- **Structure writes (merge, split, reorder, rotate, stamp):** `lopdf` (MIT) first. Fall back to qpdf (Apache 2) as a sidecar binary if lopdf breaks on real-world files.
- **Compression:** own pipeline in Rust: find image XObjects, decode, downsample with `image`, re-encode JPEG (mozjpeg if it builds on both OSes), write back, drop unused objects.

**Phase 2 spike result (2026-12-15):**
- `pdfium-render` 0.9.7 with PDFium build 8179, the exact build the crate targets. Keep the two in step when upgrading
- Binaries come from bblanchon/pdfium-binaries (community build). `npm run setup:pdfium` fetches them once per machine and checks a pinned SHA-256. They are not committed. PDFium and dependency licences are bundled with the app
- PDFium is not thread safe, so one engine thread owns it. Visible pages are queued ahead of thumbnails
- Windows 11: loads and renders. 50-page text fixture: open 17 ms, first page 142 ms, all 50 thumbnails 247 ms
- macOS (Apple silicon): loads and renders, viewer checked by hand by Ajai. No timings recorded

**Phase 4 result (2026-12-15): own pipeline, pure Rust**
- `jpeg-encoder` writes JPEGs, `jpeg-decoder` reads them. Not mozjpeg: it needs a C toolchain, CMake and NASM on every build machine
- Not `zune-jpeg`: 0.5.15 returned wrong colours for JPEGs that keep each colour in its own scan with reduced colour detail. For the same reason our own JPEGs always use one shared scan, at a cost of about 9% in size
- The whole document is edited in place, so tags, forms and attachments stay. Signature values are removed: a changed file cannot keep a valid signature
- An image is scaled only if it is drawn at more than 1.25 times the target resolution, and replaced only if that saves at least 10%. Colour spaces are never converted, so print colours stay
- Left as they are: 1-bit scans (fax), JBIG2, indexed and spot-colour mixes, colour-key masks, 12-bit JPEG. Line art stays lossless
- Grayscale adds a white layer in "Saturation" blend mode to each page. Colour goes away in any viewer that supports transparency, but text and vector colour values stay in the file
- Every result is reopened and up to 20 pages are compared with the original before it is saved
- 21 MB generated scan (9 pages) on Windows 11: 2.1 MB on Balanced in 0.6 s
- macOS (Apple silicon): compress checked by hand by Ajai. No timings recorded

**Phase 3 spike result (2026-12-15): lopdf, no qpdf**
- `lopdf` 0.48 (MIT), without its date features. No second binary to bundle or sign
- A new document is built from the kept pages. Only objects those pages need are copied, so deleted pages are gone from the file, not hidden
- Kept: inherited page attributes, bookmarks, links, form fields, layers, and (merge and organize) attachments. Links and bookmarks to pages that were left out are removed
- Not kept: accessibility tags, page labels, document scripts, XFA forms, and signature values (a signature cannot stay valid in a changed file)
- Every output is reopened in PDFium and its page count and page sizes are compared with the plan before it gets its final name. If that fails, it is retried once from PDFium's own repaired copy of the source
- Files whose author forbids rearranging pages are refused
- Windows 11, 16 real files (247 pages, from Adobe, Epic, Autodesk, Microsoft, Chrome and Edge): pages reversed, rewritten and rendered identically. 8.5 MB file: 31 ms. Repeat with `MECH_PDF_DIR=<folder> cargo test real_files -- --ignored --nocapture`
- macOS: merge and split checked by hand by Ajai. Results open in Acrobat and Preview

**Phase 5 result (2026-12-15): images through lopdf, not PDFium**
- JPEG and JPEG 2000 streams are copied out byte for byte. Everything else is stored as plain pixels without a file format, so "Original" saves it as PNG with the same pixel values, the transparency and the colour profile
- 16-bit images become 8-bit. Images written directly into the page content (inline, always tiny) are not listed
- The `png` crate (MIT/Apache) writes PNGs, because `image` cannot write 1-bit files or colour profiles the way we need
- Images to PDF puts JPEG data in without re-encoding. Location, camera details and other metadata are removed, the colour profile stays. The photo's orientation is applied
- HEIC: no permissive decoder exists, so macOS converts it with its own `/usr/bin/sips`. Windows does not offer HEIC
- PDF to images stops at 150 megapixels per page and says so
- macOS (Apple silicon): the image tools were checked by hand by Ajai. No separate result recorded for HEIC

**Consequences:** Run `npm run setup:pdfium` once per machine before the first build, otherwise the build stops on a missing resource path.

---

## ADR-004 - Originals are never modified

**Date:** 2026-12-14
**Status:** Accepted

**Decision:** Every tool writes a new file using the name suffix setting (`{name} - {tool}.pdf`). If the target exists, append ` (2)`, ` (3)`. Writes go to a temp file first, then an atomic rename.

**Exception:** Save in the Markdown app writes to the opened file (ADR-017). Write, Grid and Deck follow the rule: they save to a copy (ADR-021).

**Consequences:** No "undo after save" needed. Users never lose a source file.

---

## ADR-005 - Suite shell, PDF first

**Date:** 2026-12-14
**Status:** Accepted. Notes was replaced by the Markdown app (ADR-017). Write, Grid and Deck are live since ADR-021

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

**Details (Phase 6, 2026-12-15):**
- Flattened: the picture is appended to the page's own content. Not flattened: a Stamp annotation that other programs can move. A picture used on many pages is stored once.
- Every signed file is rendered again and compared with the original before it is published. It fails if anything but the signature changed, or if the signature did not arrive.
- A cryptographic signature already in the document is dropped from the copy, because any change makes it invalid. The original keeps it.
- Signatures can be imported from PNG and JPG (a phone photo). Paper turns transparent and the margin is cropped. Each spot is compared with the paper around it, so shadows and uneven light go too, and dust smaller than the dot of an i is dropped. The user can keep the background.
- The date is drawn by the UI as a picture, so it looks the same on screen and in the file.
- Typed signatures use Homemade Apple, Yellowtail and Satisfy: handwriting fonts under Apache 2.0 (ADR-008). They are document content and never used in the interface.

---

## ADR-008 - Licence boundary

**Date:** 2026-12-14
**Status:** Accepted

**Decision:** Only permissive licences in the shipped app (MIT, BSD, Apache 2). No Ghostscript or MuPDF (AGPL). `jpeg-encoder` also carries the IJG licence of libjpeg, which is permissive. PDFium contains the same code.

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

---

## ADR-011 - Packaging

**Date:** 2026-12-15
**Status:** Accepted. Installed and working on Windows 11 and macOS (2026-12-15)

**Decision:**
- Windows: one NSIS installer for the current user, no administrator rights. The WebView2 bootstrapper is embedded. It only runs, and only needs internet, if WebView2 is missing, and Windows 11 includes it. The full offline WebView2 would add about 127 MB.
- macOS: `.dmg` for Apple silicon, macOS 13.3 or later (the CSS needs Safari 16.4). Signed ad hoc, without the hardened runtime: with it, macOS refuses to load PDFium, because an ad hoc signature has no team.
- PDFs: the app offers itself under "Open with" and never takes over as default. On Windows the installer hooks do this (`src-tauri/windows/hooks.nsh`), because Tauri's own associations would change the default.
- One window: a second start passes its files to the running app (`tauri-plugin-single-instance`, MIT/Apache). Off in dev builds, so that dev and the installed app can run side by side.

---

## ADR-012 - Update check

**Date:** 2026-12-16
**Status:** Accepted (Ajai). Changes ADR-002

**Context:** The app is going public, and people need to get new versions.

**Decision:**
- `tauri-plugin-updater` reads `latest.json` from the GitHub releases page once per start. Can be switched off. It installs only after a click
- This is the only network code, and it lives in `src-tauri/src/updates.rs`. The interface still has no network access: the CSP and the capabilities are unchanged
- Updates are signed with our own key, and the signed version must match the announced one, so an old version cannot be passed off as new
- The app no longer says "offline" or "network off by design". It says files are never uploaded

**Consequences:** GitHub sees the IP address of everyone who leaves the check on. A lost private key ends updates for all installed copies. Versions up to 0.1.0 have no updater and need one manual install.

---

## ADR-013 - Open source under MIT

**Date:** 2026-12-16
**Status:** Accepted (Ajai)

**Decision:** MIT for the code. The MECH name and logo are excluded. The notices that ship with the app are generated by `npm run notices`.

**Consequences:** The bundled fonts use OFL-1.1 (interface) and Apache 2.0 (signatures). Five small Rust crates that Tauri needs use MPL-2.0. It only asks that changes to those files stay open, and we use them unchanged. Both are fine beside MIT and extend ADR-008.

---

## ADR-014 - MECH Office Preview

**Date:** 2026-12-16
**Status:** Accepted (Ajai: small window first). Extends ADR-011

**Decision:**
- One program, two kinds of window. A file from Explorer or Finder opens a preview window that loads its own small page (`preview.html`). The app's own window is created only when it is needed, so a preview never restores tabs or checks for updates
- Rust chooses the window (`src-tauri/src/windows.rs`), from the file name and the `openFilesIn` setting. Spreadsheets always open in the preview
- Spreadsheets are read by `calamine` (MIT) and CSV files by `csv` (Unlicense/MIT) with `encoding_rs` (Apache/MIT and BSD-3). The window asks for cells in blocks, so a large sheet stays fast. Read only: no formulas or macros are run, the saved results are shown
- The default short date format shows as 2026-12-16, because Excel shows it in the order of each computer's region
- A preview window has its own, smaller capability file. It reads only the file it was opened for, through commands that take no path, except the PDF engine's `open_pdf`
- New file types are offered under "Open with" only. The app never becomes the default by itself

**Consequences:** There is no Figma design for this window. It uses the app's title bar, buttons, page view and tokens. A Space key preview in Explorer or Finder would need separate system extensions.

---

## ADR-015 - Suite home and icon

**Date:** 2026-12-16
**Status:** Accepted (Ajai asked for the changes). Extends ADR-005

**Decision:**
- The app starts on a home screen for the whole suite. The old launcher is now the page of the PDF app. Notes, Write, Grid and Deck stay entries that cannot be clicked
- There is no Figma design for the home screen. It uses the parts of the PDF launcher
- The icon is the MECH mark in its "On Orange" colourway (Figma 10:89). Up to 64 px it shows the M alone, because the Japanese part cannot be read that small
- Release texts come from the internet. The app takes the list items and shows them as plain text, never as HTML or links

**Consequences:** Until 1.0 the app calls itself BETA (`src/lib/about.ts`).

---

## ADR-016 - PowerPoint, Markdown and code in Preview

**Date:** 2026-12-16
**Status:** Accepted (Ajai asked for the types). Extends ADR-014

**Decision:**
- Slides are drawn in the window by `@aiden0z/pptx-renderer` (Apache-2.0). Compared with `pptx-glimpse` on our own test slides and four LibreOffice templates: it got tables, patterns and shapes right that the other one did not. No Rust library could do it, and LibreOffice would be far too large to ship
- Markdown is read by `marked` (MIT) and cleaned by `dompurify` (Apache-2.0). Code is coloured by `highlight.js` (BSD-3)
- A file can come from anyone. Scripts, forms, frames, styles and foreign classes are removed. Nothing is loaded from the internet. Pictures load only from relative addresses, because a network path would tell a server who reads the file. Links copy their address and never open (since ADR-022, web links open after a question)
- JSON is laid out from its own text, not through a parser, so long numbers stay exact
- The libraries load only when a file needs them, so the other previews stay fast

**Consequences:** Slides are close to PowerPoint, not identical, mostly in charts and with missing fonts. `mtx-decompressor`, inside the slide library, uses MPL-2.0 and is unchanged, as with the Rust crates in ADR-013. `jszip` is used under MIT.

---

## ADR-017 - A Markdown app instead of Notes

**Date:** 2026-12-16
**Status:** Accepted (2026-12-16). Changes ADR-004 and ADR-005

**Context:** Notes had no plan that made it better than existing apps. Markdown is now shown well in Preview, and turning it into PDF or Word mostly needs online tools or the command line.

**Decision:**
- Notes is dropped. The Markdown app takes its place and is the first suite app after PDF and Preview
- Save writes to the file the user opened, as in every editor. This is the one exception to ADR-004, and only for Markdown files and only when the user presses Save. Through a temp file and an atomic rename. Exports never replace anything
- Editor: CodeMirror 6 (MIT). It writes its own style tag, which our CSP blocks, so it runs inside a shadow root, where it uses another way. The CSP stays as it is
- Page: the same reader and cleaner as Preview (ADR-016)
- PDF: printed by the system's web view, which both systems already have. No extra engine to ship
- Word: `docx` (MIT), built from the Markdown structure. HTML to Markdown: `turndown` (MIT) with the Joplin table plugin (MIT), after our own cleaning

**Risk:** macOS has no simple call for a PDF with pages. `createPDF` gives one long page, and developers report empty pages from the print route. That is why Phase 14 started with a trial on both systems.

**Result of the trial:** Both print from a hidden window without a dialog, with A4 pages, selectable text and Tamil script. Windows uses `PrintToPdf` and took 0.5 s for 9 pages. macOS uses `NSPrintOperation` with a save job and took 2.5 to 5 s in a debug build on GitHub's Mac. Two differences on macOS: the heading row of a long table is not repeated on the next page, and a table row can be cut by a page break between its lines. `print.css` keeps headings with their text on both, and turns off joined signs in code, because `===` copied from a PDF came out as `=`.

**Consequences:** Save refuses to write over a file that another program changed, and asks. Unsaved text is kept in `drafts.json` and comes back after a crash. The editor loads only when it is opened. Trial builds: editor about 620 KB, Word export 265 KB, HTML to Markdown 17 KB before compression.

---

## ADR-018 - An icon per file type

**Date:** 2026-12-21
**Status:** Accepted (Ajai's design and brief: Figma 191:3661)

**Context:** Every file that opens with MECH Office had the logo of the app as its icon, so PDFs and spreadsheets looked the same.

**Decision:**
- Eight icons: PDF, XLS, CSV, PPT, MD, TXT, IMG and FILE for code. DOC joined them in Phase 15 (ADR-019)
- The source is one SVG from Figma (`design-system/file-icons.svg`). `scripts/gen-file-icons.mjs` makes an .ico of seven sizes and an .icns of ten from it. Small sizes come from their own drawings
- One ProgID per icon, not one per extension as in the brief. The result in Explorer is the same. The names from 0.2.0 stay, because Windows stores them as the choice of the user and a new name would lose it
- CSV got a ProgID of its own. Someone who chose MECH Office for CSV before 0.3.0 sees the XLS icon until they choose it again

- macOS: the document types moved from `tauri.macos.conf.json` into `src-tauri/Info.plist`, because Tauri has no setting for an icon per type. Tauri merges that file, and its list replaces the one that Tauri would write. Spreadsheets and CSV, and text and code, became separate types there too. The offer stays "Alternate", so the app still does not take over as default
- The .icns files are packed by our own script on Windows, not by `iconutil`. They lie in `icons/files-mac/`, because the Windows installer takes the whole folder `icons/files/`

**Checked:** In Explorer and Finder with the 0.3.0 installers (Ajai, 2026-12-21).

---

## ADR-019 - Word files in Preview

**Date:** 2026-12-23
**Status:** Accepted

**Context:** Word was the one common Office type that Preview could not show.

**Decision:**
- `docx-preview` (Apache-2.0) draws the pages from the file, in the window, without a network. It loads only when a Word file is opened
- Its style tags would be blocked by our CSP. The text of them goes into style sheets of a shadow root, as in the Markdown editor (ADR-017). The CSP stays as it is. Fonts inside a file would need a hole in it, so they are not used
- In the trial the library lost colours and fonts, repeated page numbers, put new sections on the wrong page and skipped some text. `wordXml.ts` puts the file in order in memory before the library reads it. The file on disk is only read
- Page starts come from the places that Word stores in the file. We do not lay out pages ourselves
- Old .doc files and files with a password get a message. `.doc` is not offered under "Open with"
- Files that unpack to more than 600 MB are refused

**Consequences:** Pages are close to Word, not identical. Files that store no page starts, as some programs write them, show as long pages between their own page breaks. A missing font is replaced by a similar one, so a page can be longer than the paper. Old vector pictures (EMF, WMF) and charts are not drawn. `jsdom` (MIT) is a new development tool for the tests of `wordXml.ts`, and does not ship.

---

## ADR-020 - Test versions as updates

**Date:** 2026-12-23
**Status:** Accepted (Ajai). Adds to ADR-012

**Context:** Trying a draft meant downloading and installing it by hand on both computers. Drafts can only be read when signed in to GitHub, and the app must not hold such a login.

**Decision:**
- A switch, "Get test versions", off by default. With it on, the app also reads `latest.json` of the release "test" and offers the higher of the two versions. If that file cannot be read, only the normal answer counts
- Test versions are named `0.5.0-beta.1` and published as pre-releases, which GitHub leaves out of "latest". So copies without the switch never see them
- The workflow offers one only when both installers are there
- Same key, same signature check, same window, same file with code (`updates.rs`). Nothing more is sent

**Consequences:** Test versions are public for anyone who looks at the releases page. Switching off does not go back to an older version. The final version is built again from the same code, so it is a different file from the one that was tested.

---

## ADR-021 - Write, Grid and Deck

**Date:** 2026-12-24
**Status:** Accepted (Ajai: build all three, and always save a copy)

**Context:** The suite had entries for documents, spreadsheets and presentations, with nothing behind them. An editor for Office files is years of work, so ours stand on open source ones.

**Decision:**
- Write: `@docx-editor.dev`. Deck: `@pptx-editor.dev`. Both Apache-2.0, in exact versions. Only `core` and `react`: the same makers sell paid packages (pro, PDF export, charts), which must never come in. All bars, menus and panels are ours
- Grid: IronCalc (MIT or Apache-2.0) in Rust keeps the workbook and calculates. The window draws only the cells in view
- **Saving:** the file that was opened never changes. The first save makes a new file, later saves update that one, and only while nobody else changed it
- Files are .docx, .xlsx and .pptx. The design showed own types (.MWR, .MGR, .MDK), which no other program could open
- Unsaved work is written to the drafts folder and comes back after a crash
- PDF: the editors draw their pages, the system web view prints them, as in Markdown (ADR-017). All sheets of a print have one size, so Rust cuts each one to its page
- The CSP stays as it is. It ignores `style` attributes in drawn slides, so `useDrawnStyles` sets them again in the way it allows. It also blocks the fonts and the text shaping module that the PowerPoint editor wants to load. Text uses the fonts of the computer, and `noFonts.ts` keeps 11 MB of fonts out of the app. The editor writes two warnings about it to the console
- Charts in slides: `charts.ts` draws them through the hook that the free library has for it. Column, bar, line, area, pie, ring and scatter. Other kinds show a placeholder and are saved unchanged
- Links in documents ask before they open, as everywhere (ADR-022)
- Colours for text and shapes are content, so the palettes there are not tokens

**Left out from the design:** the comments pane of Write (comments stay in the file) and the themes of Deck.

**Consequences:** Grid cannot keep everything: charts, pictures, comments, tables, validation, pivot tables, macros and some more are missing in a saved copy. It says so when such a file is opened. IronCalc trusts its files, so `check.rs` looks at each one first, and a test opens hundreds of damaged ones. Files in .xls, .xlsb and .ods come in with their values only. Sorting 100,000 rows takes about 8 seconds. The app grows by about 7 MB for Grid. That is one more reason for the copy. Layout is close to Office, not identical, above all where a font is missing.

---

## ADR-022 - Links open in the browser, after a question

**Date:** 2026-12-26
**Status:** Accepted (Ajai: ask, then open). Changes the link rule of ADR-016 and ADR-021

**Context:** Links in a PDF did nothing, because a page is shown as a picture. Other documents only copied the address.

**Decision:**
- A click on a web or mail link shows the full address first, with Open and Copy address. Open hands it to the browser or mail program of the system. The app itself still loads nothing (ADR-002)
- One place for all: `askLink` in `store/ui.ts`, `LinkWindow`, and the command `open_link`. Only `http`, `https` and `mailto` pass. Rust checks again, because addresses come from files. The windows have no right to open addresses by themselves
- The address is shown as the browser reads it, so letters that only look like others come out as `xn--`
- PDF: `engine/links.rs` finds the links of a page, and addresses that are only written in the text. Links inside the document go to their page. They work in Preview and in the viewer, not inside a tool, where a click means something else

**Consequences:** An address in plain PDF text that runs over two lines is found up to the end of its first line. The show of Deck knows links on text, not on whole shapes.
