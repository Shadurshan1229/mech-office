//! Thin command layer between the UI and the engine. No PDF logic here.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State, WebviewWindow};

use crate::engine::compress::CompressOptions;
use crate::engine::convert::{ImageInput, PageSetup, PickedImage};
use crate::engine::images::{ImageExport, ImageFormat, ImageInfo};
use crate::engine::links::{self, PageLink};
use crate::engine::stamp::Stamp;
use crate::engine::write::{Estimate, PageRef, SplitPart, WriteOptions};
use crate::engine::{Engine, OpenedPdf, cache::RenderedPage, error::EngineError};
use crate::jobs::{JobProgress, JobResult, JobRunner, PROGRESS_EVENT};
use crate::signatures::{self, Import, Kind, Library, Signature};
use crate::windows::Previews;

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
    window: WebviewWindow,
    engine: State<'_, EngineState>,
    previews: State<'_, Previews>,
    path: PathBuf,
) -> Result<OpenedPdf, EngineError> {
    let pdf = engine.get()?.open(path).await?;
    previews.opened_pdf(window.label(), &pdf.doc_id);
    Ok(pdf)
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

#[tauri::command]
pub async fn page_links(
    engine: State<'_, EngineState>,
    doc_id: String,
    index: u32,
) -> Result<Vec<PageLink>, EngineError> {
    engine.get()?.page_links(&doc_id, index).await
}

/// Hands an address to the browser or mail program, after the user agreed (ADR-022). The app
/// itself loads nothing. Addresses come from files, so everything but web and mail is refused.
#[tauri::command]
pub async fn open_link(address: String) -> Result<(), String> {
    let address = links::web_address(&address).ok_or("This address cannot be opened.")?;
    tauri_plugin_opener::open_url(address, None::<&str>)
        .map_err(|e| format!("The link could not be opened: {e}"))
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

fn progress_events(app: AppHandle) -> impl Fn(JobProgress) + Send + Sync + 'static {
    move |progress| {
        let _ = app.emit(PROGRESS_EVENT, progress);
    }
}

/// Merge, organize and extract pages: writes `pages` as one new PDF.
#[tauri::command]
pub async fn write_page_plan(
    app: AppHandle,
    engine: State<'_, EngineState>,
    jobs: State<'_, JobRunner>,
    job_id: String,
    pages: Vec<PageRef>,
    out_path: PathBuf,
    options: WriteOptions,
) -> Result<JobResult, EngineError> {
    let engine = engine.get()?;
    jobs.run(job_id, progress_events(app), move |ctx| {
        let progress = |done: f32, label: &str| ctx.progress(done, label);
        engine
            .write_page_plan(&pages, &out_path, options, &progress)
            .map(|path| vec![path])
    })
    .await
}

/// Writes one PDF per part into `out_dir`, or into a new folder inside it.
#[tauri::command]
#[allow(clippy::too_many_arguments)] // Three are injected by Tauri.
pub async fn split_pdf(
    app: AppHandle,
    engine: State<'_, EngineState>,
    jobs: State<'_, JobRunner>,
    job_id: String,
    doc_id: String,
    parts: Vec<SplitPart>,
    out_dir: PathBuf,
    new_folder: Option<String>,
    keep_bookmarks: bool,
) -> Result<JobResult, EngineError> {
    let engine = engine.get()?;
    jobs.run(job_id, progress_events(app), move |ctx| {
        let progress = |done: f32, label: &str| ctx.progress(done, label);
        engine.split_pdf(
            &doc_id,
            &parts,
            &out_dir,
            new_folder.as_deref(),
            keep_bookmarks,
            &progress,
        )
    })
    .await
}

/// Runs engine work that blocks, away from the async threads.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, EngineError> + Send + 'static,
) -> Result<T, EngineError> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| EngineError::EngineUnavailable(e.to_string()))?
}

#[tauri::command]
pub async fn estimate_compress(
    engine: State<'_, EngineState>,
    doc_id: String,
    options: CompressOptions,
) -> Result<Estimate, EngineError> {
    let engine = engine.get()?;
    blocking(move || engine.estimate_compress(&doc_id, options)).await
}

/// Like `render_page`, but shows the page as it will look after compression.
#[tauri::command]
pub async fn preview_compressed(
    engine: State<'_, EngineState>,
    doc_id: String,
    index: u32,
    scale: f32,
    options: CompressOptions,
) -> Result<PageImage, EngineError> {
    let engine = engine.get()?;
    blocking(move || engine.preview_compressed(&doc_id, index, scale, options))
        .await
        .map(Into::into)
}

/// Saves a compressed copy. `outputPaths` is empty if the copy would not have been smaller.
#[tauri::command]
pub async fn compress_pdf(
    app: AppHandle,
    engine: State<'_, EngineState>,
    jobs: State<'_, JobRunner>,
    job_id: String,
    doc_id: String,
    options: CompressOptions,
    out_path: PathBuf,
) -> Result<JobResult, EngineError> {
    let engine = engine.get()?;
    jobs.run(job_id, progress_events(app), move |ctx| {
        let progress = |done: f32, label: &str| ctx.progress(done, label);
        engine
            .compress_pdf(&doc_id, options, &out_path, &progress)
            .map(|path| path.into_iter().collect())
    })
    .await
}

/// Every image in the document. The UI does the filtering, so its switches react at once.
#[tauri::command]
pub async fn list_images(
    engine: State<'_, EngineState>,
    doc_id: String,
) -> Result<Vec<ImageInfo>, EngineError> {
    let engine = engine.get()?;
    blocking(move || engine.list_images(&doc_id)).await
}

/// `side` is the longest side in pixels.
#[tauri::command]
pub async fn preview_image(
    engine: State<'_, EngineState>,
    doc_id: String,
    id: usize,
    side: usize,
) -> Result<PageImage, EngineError> {
    let engine = engine.get()?;
    blocking(move || engine.preview_image(&doc_id, id, side))
        .await
        .map(Into::into)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)] // Three are injected by Tauri.
pub async fn export_images(
    app: AppHandle,
    engine: State<'_, EngineState>,
    jobs: State<'_, JobRunner>,
    job_id: String,
    doc_id: String,
    images: Vec<ImageExport>,
    format: ImageFormat,
    out_dir: PathBuf,
    new_folder: Option<String>,
) -> Result<JobResult, EngineError> {
    let engine = engine.get()?;
    jobs.run(job_id, progress_events(app), move |ctx| {
        let progress = |done: f32, label: &str| ctx.progress(done, label);
        engine.export_images(
            &doc_id,
            &images,
            format,
            &out_dir,
            new_folder.as_deref(),
            &progress,
        )
    })
    .await
}

/// One page to save as an image. `index` is 0-based.
#[derive(Deserialize)]
pub struct PageExport {
    index: u32,
    name: String,
}

#[tauri::command]
#[allow(clippy::too_many_arguments)] // Three are injected by Tauri.
pub async fn pages_to_images(
    app: AppHandle,
    engine: State<'_, EngineState>,
    jobs: State<'_, JobRunner>,
    job_id: String,
    doc_id: String,
    pages: Vec<PageExport>,
    format: ImageFormat,
    dpi: u16,
    out_dir: PathBuf,
    new_folder: Option<String>,
) -> Result<JobResult, EngineError> {
    let engine = engine.get()?;
    let pages: Vec<(u32, String)> = pages.into_iter().map(|p| (p.index, p.name)).collect();
    jobs.run(job_id, progress_events(app), move |ctx| {
        let progress = |done: f32, label: &str| ctx.progress(done, label);
        engine.pages_to_images(
            &doc_id,
            &pages,
            format,
            dpi,
            &out_dir,
            new_folder.as_deref(),
            &progress,
        )
    })
    .await
}

/// Reads an image file for the images to PDF tool. `side` is the size of its preview.
#[tauri::command]
pub async fn open_image(
    engine: State<'_, EngineState>,
    path: PathBuf,
    side: u32,
) -> Result<PickedImage, EngineError> {
    let engine = engine.get()?;
    blocking(move || engine.open_image(&path, side)).await
}

#[tauri::command]
pub async fn images_to_pdf(
    app: AppHandle,
    engine: State<'_, EngineState>,
    jobs: State<'_, JobRunner>,
    job_id: String,
    images: Vec<ImageInput>,
    setup: PageSetup,
    out_path: PathBuf,
) -> Result<JobResult, EngineError> {
    let engine = engine.get()?;
    jobs.run(job_id, progress_events(app), move |ctx| {
        let progress = |done: f32, label: &str| ctx.progress(done, label);
        engine
            .images_to_pdf(&images, setup, &out_path, &progress)
            .map(|path| vec![path])
    })
    .await
}

/// A saved signature and where its picture is.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedSignature {
    #[serde(flatten)]
    signature: Signature,
    png_path: PathBuf,
}

impl SavedSignature {
    fn new(library: &Library, signature: Signature) -> Result<Self, EngineError> {
        Ok(Self {
            png_path: library.path(&signature.id)?,
            signature,
        })
    }
}

/// Newest first.
#[tauri::command]
pub async fn list_signatures(
    library: State<'_, Library>,
) -> Result<Vec<SavedSignature>, EngineError> {
    library
        .list()
        .into_iter()
        .map(|s| SavedSignature::new(&library, s))
        .collect()
}

/// `png` is the finished picture, with a transparent background.
#[tauri::command]
pub async fn add_signature(
    library: State<'_, Library>,
    name: String,
    kind: Kind,
    created_at: String,
    png: Vec<u8>,
) -> Result<SavedSignature, EngineError> {
    let signature = library.add(&name, kind, created_at, &png)?;
    SavedSignature::new(&library, signature)
}

#[tauri::command]
pub async fn remove_signature(library: State<'_, Library>, id: String) -> Result<(), EngineError> {
    library.remove(&id)
}

/// What to put on a page: a saved signature by its id, or a finished PNG such as a date.
#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StampImage {
    Signature(String),
    Png(Vec<u8>),
}

/// Saves a copy with signatures on its pages.
#[tauri::command]
#[allow(clippy::too_many_arguments)] // Four are injected by Tauri.
pub async fn stamp_images(
    app: AppHandle,
    engine: State<'_, EngineState>,
    library: State<'_, Library>,
    jobs: State<'_, JobRunner>,
    job_id: String,
    doc_id: String,
    images: Vec<StampImage>,
    stamps: Vec<Stamp>,
    flatten: bool,
    out_path: PathBuf,
) -> Result<JobResult, EngineError> {
    let engine = engine.get()?;
    let images: Vec<Vec<u8>> = images
        .into_iter()
        .map(|image| match image {
            StampImage::Signature(id) => library.read(&id),
            StampImage::Png(bytes) => Ok(bytes),
        })
        .collect::<Result<_, _>>()?;
    jobs.run(job_id, progress_events(app), move |ctx| {
        let progress = |done: f32, label: &str| ctx.progress(done, label);
        engine
            .stamp_images(&doc_id, &images, &stamps, flatten, &out_path, &progress)
            .map(|path| vec![path])
    })
    .await
}

/// Reads a PNG the user picked. Nothing is saved until `add_signature`.
#[tauri::command]
pub async fn import_signature(
    path: PathBuf,
    clear_background: bool,
) -> Result<Import, EngineError> {
    blocking(move || signatures::import(&path, clear_background)).await
}

#[tauri::command]
pub fn cancel_job(jobs: State<'_, JobRunner>, job_id: String) {
    jobs.cancel(&job_id);
}
