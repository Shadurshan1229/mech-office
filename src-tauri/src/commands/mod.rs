//! Thin command layer between the UI and the engine. No PDF logic here.

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::engine::{Engine, OpenedPdf, cache::RenderedPage, error::EngineError};
use crate::jobs::JobRunner;

/// The engine, or why it could not start. A missing PDFium library must not stop the app
/// from opening; the reason is shown when the user opens a file.
pub struct EngineState(pub Result<Engine, String>);

impl EngineState {
    fn get(&self) -> Result<Engine, EngineError> {
        self.0.clone().map_err(EngineError::EngineUnavailable)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageImage {
    png_path: PathBuf,
    width_px: u32,
    height_px: u32,
}

impl From<RenderedPage> for PageImage {
    fn from(p: RenderedPage) -> Self {
        Self {
            png_path: p.path,
            width_px: p.width_px,
            height_px: p.height_px,
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ThumbReady {
    doc_id: String,
    index: u32,
    png_path: PathBuf,
}

#[tauri::command]
pub async fn open_pdf(
    engine: State<'_, EngineState>,
    path: PathBuf,
) -> Result<OpenedPdf, EngineError> {
    engine.get()?.open(path).await
}

/// `scale` is pixels per PDF point, including the display's pixel ratio.
#[tauri::command]
pub async fn render_page(
    engine: State<'_, EngineState>,
    doc_id: String,
    index: u32,
    scale: f32,
) -> Result<PageImage, EngineError> {
    engine
        .get()?
        .render_page(&doc_id, index, scale)
        .await
        .map(Into::into)
}

/// Emits `thumb-ready` for each page in order. Returns when all are done or the document closes.
#[tauri::command]
pub async fn render_thumbs(
    app: AppHandle,
    engine: State<'_, EngineState>,
    doc_id: String,
    width: u32,
) -> Result<(), EngineError> {
    let engine = engine.get()?;
    let width = width.clamp(32, 512);
    for index in 0..engine.page_count(&doc_id).await? {
        match engine.render_thumb(&doc_id, index, width).await {
            Ok(t) => {
                let ready = ThumbReady {
                    doc_id: doc_id.clone(),
                    index,
                    png_path: t.path,
                };
                let _ = app.emit("thumb-ready", ready);
            }
            Err(EngineError::DocumentClosed) => return Ok(()),
            // One bad page must not stop the rest; its slot keeps the blank placeholder.
            Err(_) => {}
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn close_pdf(engine: State<'_, EngineState>, doc_id: String) -> Result<(), EngineError> {
    engine.get()?.close(&doc_id).await
}

/// Which of these files still exist. Used to grey out missing entries in the recent list.
#[tauri::command]
pub async fn files_exist(paths: Vec<PathBuf>) -> Vec<bool> {
    // A disconnected network drive can block for seconds, so keep it off the async threads.
    let count = paths.len();
    tauri::async_runtime::spawn_blocking(move || paths.iter().map(|p| Path::is_file(p)).collect())
        .await
        .unwrap_or_else(|_| vec![true; count])
}

#[tauri::command]
pub fn cancel_job(jobs: State<'_, JobRunner>, job_id: String) {
    jobs.cancel(&job_id);
}
