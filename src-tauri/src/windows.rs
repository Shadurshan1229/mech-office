//! Which window shows a file: the app itself, or a small preview window per file (ADR-014).
//! Both run in the same program, so "Open in MECH Office" is instant.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde::Serialize;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::commands::EngineState;
use crate::engine::error::EngineError;
use crate::opened::{self, OpenedFiles};
use crate::sheets::{CellText, SheetSize, TableInfo, Tables};

pub const MAIN: &str = "main";
const PREVIEW: &str = "preview-";

const TABLES: &[&str] = &["xlsx", "xlsm", "xlsb", "xls", "ods", "csv", "tsv"];
const IMAGES: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "svg"];
/// Safari's engine reads these, the one on Windows does not.
const MAC_IMAGES: &[&str] = &["heic", "heif", "tif", "tiff"];

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Pdf,
    Table,
    Image,
}

impl Kind {
    /// From the file name, which is also how Explorer and Finder choose the app.
    fn of(path: &Path) -> Option<Self> {
        let extension = path.extension()?.to_string_lossy().to_ascii_lowercase();
        let extension = extension.as_str();
        if extension == "pdf" {
            Some(Self::Pdf)
        } else if TABLES.contains(&extension) {
            Some(Self::Table)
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

/// Settings > General > "Files opened from Explorer". Spreadsheets have no place in the app yet.
fn use_preview(app: &AppHandle, kind: Kind) -> bool {
    if kind == Kind::Table {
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
        assert_eq!(Kind::of(Path::new("e.exe")), None);
        assert_eq!(Kind::of(Path::new("pdf")), None);
    }
}
