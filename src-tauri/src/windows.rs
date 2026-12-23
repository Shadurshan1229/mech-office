//! Which window shows a file: the app itself, or a small preview window per file (ADR-014).
//! Both run in the same program, so "Open in MECH Office" is instant.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde::Serialize;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::commands::EngineState;
use crate::document::{self, TextFile};
use crate::engine::error::EngineError;
use crate::opened::{self, OpenedFiles};
use crate::sheets::{CellText, SheetSize, TableInfo, Tables};

pub const MAIN: &str = "main";
const PREVIEW: &str = "preview-";

const TABLES: &[&str] = &["xlsx", "xlsm", "xlsb", "xls", "ods", "csv", "tsv"];
const SLIDES: &[&str] = &["pptx", "pptm", "ppsx", "ppt"];
const WORD: &[&str] = &["docx", "docm", "dotx", "doc"];
const MARKDOWN: &[&str] = &["md", "markdown", "mdx"];
const CODE: &[&str] = &[
    "txt",
    "log",
    "json",
    "jsonc",
    "xml",
    "yml",
    "yaml",
    "toml",
    "ini",
    "conf",
    "properties",
    "env",
    "html",
    "htm",
    "css",
    "scss",
    "less",
    "js",
    "mjs",
    "cjs",
    "jsx",
    "ts",
    "mts",
    "cts",
    "tsx",
    "vue",
    "svelte",
    "py",
    "rb",
    "php",
    "java",
    "kt",
    "kts",
    "scala",
    "go",
    "rs",
    "swift",
    "dart",
    "c",
    "h",
    "cc",
    "cpp",
    "hpp",
    "cs",
    "m",
    "sql",
    "graphql",
    "lua",
    "r",
    "pl",
    "sh",
    "bash",
    "zsh",
    "ps1",
    "psm1",
    "bat",
    "cmd",
    "diff",
    "patch",
    "tex",
    "dockerfile",
];
/// Files that are known by their whole name.
const CODE_NAMES: &[&str] = &[
    "dockerfile",
    "makefile",
    "license",
    "readme",
    ".gitignore",
    ".gitattributes",
    ".editorconfig",
    ".env",
];
const IMAGES: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "svg"];
/// Safari's engine reads these, the one on Windows does not.
const MAC_IMAGES: &[&str] = &["heic", "heif", "tif", "tiff"];

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Pdf,
    Table,
    Image,
    Slides,
    Word,
    Markdown,
    /// Any other text, code or not.
    Code,
}

impl Kind {
    /// From the file name, which is also how Explorer and Finder choose the app.
    pub fn of(path: &Path) -> Option<Self> {
        let name = path.file_name()?.to_string_lossy().to_ascii_lowercase();
        if CODE_NAMES.contains(&name.as_str()) {
            return Some(Self::Code);
        }
        let extension = path.extension()?.to_string_lossy().to_ascii_lowercase();
        let extension = extension.as_str();
        if extension == "pdf" {
            Some(Self::Pdf)
        } else if TABLES.contains(&extension) {
            Some(Self::Table)
        } else if SLIDES.contains(&extension) {
            Some(Self::Slides)
        } else if WORD.contains(&extension) {
            Some(Self::Word)
        } else if MARKDOWN.contains(&extension) {
            Some(Self::Markdown)
        } else if CODE.contains(&extension) {
            Some(Self::Code)
        } else if IMAGES.contains(&extension)
            || (cfg!(target_os = "macos") && MAC_IMAGES.contains(&extension))
        {
            Some(Self::Image)
        } else {
            None
        }
    }
}

/// What a preview window holds. Its label is the key.
struct Shown {
    path: PathBuf,
    kind: Kind,
    /// Documents it opened in the PDF engine.
    docs: Vec<String>,
}

#[derive(Default)]
pub struct Previews {
    shown: Mutex<HashMap<String, Shown>>,
    next: AtomicU32,
}

impl Previews {
    fn shown(&self) -> MutexGuard<'_, HashMap<String, Shown>> {
        self.shown.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Remembers a PDF, so it is closed together with its window.
    pub fn opened_pdf(&self, window: &str, doc_id: &str) {
        if let Some(shown) = self.shown().get_mut(window) {
            shown.docs.push(doc_id.to_string());
        }
    }
}

/// Settings > General > "Files opened from Explorer". Only these have a place in the app.
fn use_preview(app: &AppHandle, kind: Kind) -> bool {
    if !matches!(kind, Kind::Pdf | Kind::Image | Kind::Markdown) {
        return true;
    }
    let chosen = app
        .path()
        .app_data_dir()
        .ok()
        .and_then(|dir| std::fs::read(dir.join("settings.json")).ok())
        .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
        .and_then(|settings| Some(settings.get("openFilesIn")?.as_str()? == "office"));
    !chosen.unwrap_or(false)
}

fn focus(window: &WebviewWindow) {
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}

/// Opens the app's own window, or brings it to the front.
pub fn show_main(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(MAIN) {
        focus(&window);
        return Ok(());
    }
    let config = app.config().app.windows[0].clone();
    WebviewWindowBuilder::from_config(app, &config)?.build()?;
    Ok(())
}

fn show_preview(app: &AppHandle, path: PathBuf, kind: Kind) -> tauri::Result<()> {
    let previews = app.state::<Previews>();
    let open = previews
        .shown()
        .iter()
        .find(|(_, s)| s.path == path)
        .map(|(label, _)| label.clone());
    if let Some(window) = open.and_then(|label| app.get_webview_window(&label)) {
        focus(&window);
        return Ok(());
    }
    if kind == Kind::Image {
        // The window loads the picture itself, and may read only this file.
        app.asset_protocol_scope().allow_file(&path)?;
    }
    let number = previews.next.fetch_add(1, Ordering::Relaxed);
    let label = format!("{PREVIEW}{number}");
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();

    // The same frame as the main window on this system, only smaller.
    let mut config = app.config().app.windows[0].clone();
    config.label.clone_from(&label);
    config.title = name;
    config.url = WebviewUrl::App("preview.html".into());
    (config.width, config.height) = (1000.0, 780.0);
    (config.min_width, config.min_height) = (Some(560.0), Some(400.0));

    previews.shown().insert(
        label.clone(),
        Shown {
            path,
            kind,
            docs: Vec::new(),
        },
    );
    let built = WebviewWindowBuilder::from_config(app, &config).and_then(|b| b.build());
    if built.is_err() {
        previews.shown().remove(&label);
    }
    focus(&built?);
    Ok(())
}

/// Shows files that Explorer, Finder or the command line asked for. Without files, shows the app.
/// Not on the main thread: creating a window there can lock up on Windows.
pub fn open(app: &AppHandle, files: Vec<PathBuf>) {
    let mut for_main = Vec::new();
    let none = files.is_empty();
    for path in files {
        match Kind::of(&path) {
            Some(kind) if use_preview(app, kind) => {
                if let Err(e) = show_preview(app, path, kind) {
                    eprintln!("{e}");
                }
            }
            _ => for_main.push(path),
        }
    }
    if none || !for_main.is_empty() {
        opened::show(app, for_main);
    }
}

/// `open`, from places that run on the main thread.
pub fn open_soon(app: &AppHandle, files: Vec<PathBuf>) {
    let app = app.clone();
    std::thread::spawn(move || open(&app, files));
}

/// Lets go of the file when its window closes.
pub fn closed(app: &AppHandle, label: &str) {
    let Some(shown) = app.state::<Previews>().shown().remove(label) else {
        return;
    };
    app.state::<Tables>().close(label);
    if let Ok(engine) = app.state::<EngineState>().0.clone() {
        tauri::async_runtime::spawn(async move {
            for doc_id in shown.docs {
                let _ = engine.close(&doc_id).await;
            }
        });
    }
}

/// The Preview app: shows files that were picked in MECH Office.
#[tauri::command]
pub async fn open_previews(app: AppHandle, paths: Vec<PathBuf>) -> Result<(), String> {
    for path in paths {
        let kind = Kind::of(&path).ok_or("This type of file cannot be previewed.")?;
        show_preview(&app, path, kind).map_err(|e| format!("The preview did not open: {e}"))?;
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewFile {
    path: PathBuf,
    kind: Kind,
    size_bytes: u64,
}

/// The file this window was made for.
#[tauri::command]
pub async fn preview_file(
    window: WebviewWindow,
    previews: State<'_, Previews>,
) -> Result<PreviewFile, EngineError> {
    let (path, kind) = previews
        .shown()
        .get(window.label())
        .map(|s| (s.path.clone(), s.kind))
        .ok_or(EngineError::DocumentClosed)?;
    let size_bytes = std::fs::metadata(&path)
        .map_err(EngineError::from_file_io)?
        .len();
    Ok(PreviewFile {
        path,
        kind,
        size_bytes,
    })
}

/// "Open in MECH Office": hands the file to the app and closes the preview.
#[tauri::command]
pub async fn open_in_office(
    app: AppHandle,
    window: WebviewWindow,
    previews: State<'_, Previews>,
) -> Result<(), String> {
    let path = previews
        .shown()
        .get(window.label())
        .map(|s| s.path.clone())
        .ok_or("This preview is already closed.")?;
    app.state::<OpenedFiles>().add([path]);
    show_main(&app).map_err(|e| format!("MECH Office could not open: {e}"))?;
    opened::tell(&app);
    window.close().map_err(|e| e.to_string())
}

/// Runs off the main thread: the file may be on a slow disk. `kind` keeps a window to its own sort of file.
async fn read_own<T: Send + 'static>(
    window: &WebviewWindow,
    previews: &Previews,
    kinds: &[Kind],
    read: impl FnOnce(&Path) -> Result<T, EngineError> + Send + 'static,
) -> Result<T, EngineError> {
    let path = previews
        .shown()
        .get(window.label())
        .filter(|s| kinds.contains(&s.kind))
        .map(|s| s.path.clone())
        .ok_or(EngineError::DocumentClosed)?;
    tauri::async_runtime::spawn_blocking(move || read(&path))
        .await
        .map_err(|e| EngineError::Render(e.to_string()))?
}

#[tauri::command]
pub async fn preview_text(
    window: WebviewWindow,
    previews: State<'_, Previews>,
) -> Result<TextFile, EngineError> {
    let kinds = [Kind::Markdown, Kind::Code];
    read_own(&window, &previews, &kinds, document::read_text).await
}

#[tauri::command]
pub async fn preview_slides(
    window: WebviewWindow,
    previews: State<'_, Previews>,
) -> Result<tauri::ipc::Response, EngineError> {
    let bytes = read_own(&window, &previews, &[Kind::Slides], document::read_slides).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn preview_word(
    window: WebviewWindow,
    previews: State<'_, Previews>,
) -> Result<tauri::ipc::Response, EngineError> {
    let bytes = read_own(&window, &previews, &[Kind::Word], document::read_word).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// The path of a picture that a Markdown file shows, if it is beside that file.
#[tauri::command]
pub async fn preview_picture(
    app: AppHandle,
    window: WebviewWindow,
    previews: State<'_, Previews>,
    address: String,
) -> Result<Option<PathBuf>, EngineError> {
    let found = read_own(&window, &previews, &[Kind::Markdown], move |file| {
        Ok(document::beside(file, &address).filter(|p| Kind::of(p) == Some(Kind::Image)))
    })
    .await?;
    // The window loads the picture itself, and may read only this file.
    Ok(found.filter(|p| app.asset_protocol_scope().allow_file(p).is_ok()))
}

#[tauri::command]
pub async fn open_table(
    window: WebviewWindow,
    previews: State<'_, Previews>,
    tables: State<'_, Tables>,
) -> Result<TableInfo, EngineError> {
    let path = previews.shown().get(window.label()).map(|s| s.path.clone());
    let path = path.ok_or(EngineError::DocumentClosed)?;
    tables.open(window.label().to_string(), path).await
}

#[tauri::command]
pub async fn table_size(
    window: WebviewWindow,
    tables: State<'_, Tables>,
    sheet: usize,
) -> Result<SheetSize, EngineError> {
    tables.size(window.label(), sheet).await
}

#[tauri::command]
pub async fn table_cells(
    window: WebviewWindow,
    tables: State<'_, Tables>,
    sheet: usize,
    row: usize,
    rows: usize,
    column: usize,
    columns: usize,
) -> Result<Vec<Vec<CellText>>, EngineError> {
    tables
        .read(window.label(), sheet, (row, rows), (column, columns))
        .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kind_comes_from_the_file_name() {
        assert_eq!(Kind::of(Path::new("a.PDF")), Some(Kind::Pdf));
        assert_eq!(Kind::of(Path::new("C:/x/b.Xlsx")), Some(Kind::Table));
        assert_eq!(Kind::of(Path::new("c.csv")), Some(Kind::Table));
        assert_eq!(Kind::of(Path::new("d.jpeg")), Some(Kind::Image));
        assert_eq!(Kind::of(Path::new("d.PPTX")), Some(Kind::Slides));
        assert_eq!(Kind::of(Path::new("d.Docx")), Some(Kind::Word));
        assert_eq!(Kind::of(Path::new("README.md")), Some(Kind::Markdown));
        assert_eq!(Kind::of(Path::new("main.rs")), Some(Kind::Code));
        assert_eq!(Kind::of(Path::new("x/Dockerfile")), Some(Kind::Code));
        assert_eq!(Kind::of(Path::new(".gitignore")), Some(Kind::Code));
        assert_eq!(Kind::of(Path::new("e.exe")), None);
        assert_eq!(Kind::of(Path::new("pdf")), None);
    }
}
