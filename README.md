# MECH Office

PDF tools and a small office suite for Windows 11 and macOS that run on your own computer. No uploads, no account, no tracking.

- **Merge and organize**: combine files, reorder, rotate, duplicate and delete pages
- **Split and extract** pages
- **Compress**, with the result shown before you save
- **Images**: get the pictures out of a PDF, turn images into a PDF, or pages into images
- **Sign** with a drawn, typed or imported signature
- **MECH Office Preview**: a small, fast window for PDFs, Excel (`.xlsx`, `.xlsm`, `.xlsb`, `.xls`), OpenDocument (`.ods`), CSV, Word, PowerPoint, Markdown, code and images, without opening the full app
- **Write**: edit Word documents (`.docx`), save as PDF or Markdown
- **Grid**: edit Excel workbooks (`.xlsx`) and CSV with formulas, save as PDF or CSV
- **Deck**: edit and show PowerPoint presentations (`.pptx`), save as PDF
- **Markdown**: write with the finished page beside it, save as PDF, Word or HTML, and turn web pages into Markdown

Originals are never changed: every result is a new file. Write, Grid and Deck save to a copy. Only Save in the Markdown editor writes to the file you opened.

## Install
Download the latest version from [Releases](https://github.com/Shadurshan1229/mech-office/releases/latest): the `.exe` for Windows 11, the `.dmg` for a Mac with Apple silicon (macOS 13.3 or later).

The app is not signed with a paid certificate, so your system warns you the first time:
- Windows: "Windows protected your PC" > More info > Run anyway
- macOS: start it once, then System Settings > Privacy & Security > Open Anyway. Before macOS 15: right-click the app > Open

MECH Office appears under "Open with" for PDFs, spreadsheets and images, and does not change your default apps. Files opened that way show in MECH Office Preview. To open a type with a double-click: Windows Settings > Apps > Default apps, or on macOS Get Info on a file > Open with > Change All.

## Privacy
Every tool works without internet. The app goes online for one thing: on start it asks GitHub for the latest version number. GitHub sees your IP address, as with any website. You can switch this off in Settings > Privacy & storage. An update is only downloaded when you click Update now. A link in a document opens in your browser, after the app has shown you its address.

## Build it yourself
You need Rust, Node 20 or later and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).
```
npm ci
npm run setup:pdfium   # once: downloads PDFium and checks its SHA-256
npm run tauri dev
```
Tests: `npm test`, and `cargo test` in `src-tauri`. Installer for your system: `npm run tauri build`. On Windows, close MECH Office before installing.

## Contribute
Bug reports and pull requests are welcome. For anything larger, open an issue first. Please don't attach private PDFs to issues.

Read [the project rules](docs/build/CLAUDE.md) and [the decisions](docs/decisions/ADR.md) before changing code. Most important: no uploads or tracking, never overwrite an original, and only permissive licences. How versions are published: [RELEASING.md](docs/build/RELEASING.md).

## Licence
[MIT](LICENSE). The MECH name and logo are not covered: use your own for a changed version. Licences of the software inside are in [THIRD-PARTY-NOTICES.txt](src-tauri/resources/THIRD-PARTY-NOTICES.txt).
