//! PDF engine. All PDF parsing and rendering happens here (CLAUDE.md, "Engine boundary").
//!
//! PDFium is not thread safe, so one thread owns the library and every open document.
//! Work is queued to it as closures: urgent work (opening, visible pages) always runs
//! before background work (thumbnails).

pub mod cache;
pub mod compress;
pub mod convert;
pub mod error;
pub mod images;
pub mod links;
pub mod output;
mod render;
pub mod stamp;
mod structure;
pub mod write;

use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, PoisonError};
use std::time::SystemTime;

use pdfium_render::prelude::*;
use serde::Serialize;
use tokio::sync::oneshot;

use cache::{RenderCache, RenderedPage};
use compress::Prepared;
use error::EngineError;

type Task = Box<dyn FnOnce(&mut State) + Send>;

#[derive(Clone, Copy)]
enum Priority {
    Urgent,
    Background,
}

#[derive(Default)]
struct Queue {
    urgent: VecDeque<Task>,
    background: VecDeque<Task>,
}

type SharedQueue = Arc<(Mutex<Queue>, Condvar)>;

struct State {
    pdfium: &'static Pdfium,
    docs: HashMap<String, OpenDoc>,
}

struct OpenDoc {
    pdf: PdfDocument<'static>,
    file: SourceFile,
}

/// What the engine remembers about the file behind an open document.
#[derive(Clone, Debug)]
struct SourceFile {
    path: PathBuf,
    size_bytes: u64,
    modified: Option<SystemTime>,
    /// The author allows pages to be rearranged. Always true for files without protection.
    can_assemble: bool,
    /// The author allows the content to be changed.
    can_modify: bool,
    /// The author allows text and pictures to be copied out.
    can_copy: bool,
}

impl SourceFile {
    fn name(&self) -> String {
        self.path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default()
    }
}

impl State {
    fn doc(&self, id: &str) -> Result<&PdfDocument<'static>, EngineError> {
        self.docs
            .get(id)
            .map(|d| &d.pdf)
            .ok_or(EngineError::DocumentClosed)
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedPdf {
    pub doc_id: String,
    pub page_count: u32,
    pub size_bytes: u64,
    pub encrypted: bool,
    /// `[width, height]` per page in PDF points, so the UI can lay out pages before they render.
    pub page_sizes: Vec<[f32; 2]>,
}

type Last<T> = Arc<Mutex<Option<(String, Arc<T>)>>>;

#[derive(Clone)]
pub struct Engine {
    queue: SharedQueue,
    cache: Arc<RenderCache>,
    /// The document last used in the compress tool, so trying presets does not reread it.
    prepared: Last<Prepared>,
    /// The same for the extract images tool.
    images: Last<images::ImageSet>,
}

impl Engine {
    /// Loads PDFium from `library_dir` and starts the engine thread.
    pub fn start(library_dir: &Path, cache_root: &Path) -> Result<Self, EngineError> {
        let unavailable = |e: String| EngineError::EngineUnavailable(e);
        let library = Pdfium::pdfium_platform_library_name_at_path(library_dir);
        if !library.exists() {
            return Err(unavailable(format!("{} is missing", library.display())));
        }
        let cache = Arc::new(RenderCache::create(cache_root)?);
        let queue = SharedQueue::default();
        let worker_queue = Arc::clone(&queue);
        let (ready_tx, ready_rx) = std::sync::mpsc::channel();
        std::thread::Builder::new()
            .name("pdf-engine".into())
            .spawn(move || match Pdfium::bind_to_library(&library) {
                Ok(bindings) => {
                    // Lives for the whole process: open documents borrow from it.
                    let pdfium: &'static Pdfium = Box::leak(Box::new(Pdfium::new(bindings)));
                    let _ = ready_tx.send(Ok(()));
                    run(
                        &worker_queue,
                        State {
                            pdfium,
                            docs: HashMap::new(),
                        },
                    );
                }
                Err(e) => {
                    let _ = ready_tx.send(Err(e.to_string()));
                }
            })
            .map_err(|e| unavailable(e.to_string()))?;
        ready_rx
            .recv()
            .map_err(|_| unavailable("the engine stopped".into()))?
            .map_err(unavailable)?;
        Ok(Self {
            queue,
            cache,
            prepared: Last::default(),
            images: Last::default(),
        })
    }

    pub fn cache(&self) -> &RenderCache {
        &self.cache
    }

    /// Queues `f` for the engine thread.
    fn submit<T, F>(&self, priority: Priority, f: F) -> oneshot::Receiver<Result<T, EngineError>>
    where
        T: Send + 'static,
        F: FnOnce(&mut State) -> Result<T, EngineError> + Send + 'static,
    {
        let (tx, rx) = oneshot::channel();
        let task: Task = Box::new(move |state| {
            // Skip work nobody is waiting for any more.
            if !tx.is_closed() {
                let _ = tx.send(f(state));
            }
        });
        {
            let (lock, ready) = &*self.queue;
            let mut queue = lock.lock().unwrap_or_else(PoisonError::into_inner);
            match priority {
                Priority::Urgent => queue.urgent.push_back(task),
                Priority::Background => queue.background.push_back(task),
            }
            ready.notify_one();
        }
        rx
    }

    async fn call<T, F>(&self, priority: Priority, f: F) -> Result<T, EngineError>
    where
        T: Send + 'static,
        F: FnOnce(&mut State) -> Result<T, EngineError> + Send + 'static,
    {
        self.submit(priority, f)
            .await
            .map_err(|_| EngineError::EngineUnavailable("the engine stopped".into()))?
    }

    /// Like `call`, for worker threads. Must not be used on an async thread.
    fn call_blocking<T, F>(&self, f: F) -> Result<T, EngineError>
    where
        T: Send + 'static,
        F: FnOnce(&mut State) -> Result<T, EngineError> + Send + 'static,
    {
        self.submit(Priority::Urgent, f)
            .blocking_recv()
            .map_err(|_| EngineError::EngineUnavailable("the engine stopped".into()))?
    }

    pub async fn open(&self, path: PathBuf) -> Result<OpenedPdf, EngineError> {
        let cache = Arc::clone(&self.cache);
        self.call(Priority::Urgent, move |state| {
            let meta = std::fs::metadata(&path).map_err(EngineError::from_file_io)?;
            if !meta.is_file() {
                return Err(EngineError::Damaged);
            }
            let doc = state
                .pdfium
                .load_pdf_from_file(&path, None)
                .map_err(EngineError::from_open)?;
            let page_sizes = render::page_sizes(&doc)?;
            if page_sizes.is_empty() {
                return Err(EngineError::Damaged);
            }
            let encrypted = !matches!(
                doc.permissions().security_handler_revision(),
                Ok(PdfSecurityHandlerRevision::Unprotected) | Err(_)
            );
            let doc_id = uuid::Uuid::new_v4().to_string();
            cache.add_doc(&doc_id)?;
            let can_assemble =
                !encrypted || doc.permissions().can_assemble_document().unwrap_or(false);
            let can_modify = !encrypted
                || doc
                    .permissions()
                    .can_modify_document_content()
                    .unwrap_or(false);
            let can_copy = !encrypted
                || doc
                    .permissions()
                    .can_extract_text_and_graphics()
                    .unwrap_or(false);
            let file = SourceFile {
                path,
                size_bytes: meta.len(),
                modified: meta.modified().ok(),
                can_assemble,
                can_modify,
                can_copy,
            };
            state
                .docs
                .insert(doc_id.clone(), OpenDoc { pdf: doc, file });
            Ok(OpenedPdf {
                doc_id,
                page_count: page_sizes.len() as u32,
                size_bytes: meta.len(),
                encrypted,
                page_sizes,
            })
        })
        .await
    }

    /// `scale` is pixels per PDF point.
    pub async fn render_page(
        &self,
        doc_id: &str,
        index: u32,
        scale: f32,
    ) -> Result<RenderedPage, EngineError> {
        let key = format!("p{index}-{:.0}", scale * 1000.0);
        if let Some(hit) = self.cache.get(doc_id, &key) {
            return Ok(hit);
        }
        let id = doc_id.to_owned();
        let image = self
            .call(Priority::Urgent, move |s| {
                render::page(s.doc(&id)?, index, scale)
            })
            .await?;
        self.store(doc_id, key, image, true).await
    }

    pub async fn render_thumb(
        &self,
        doc_id: &str,
        index: u32,
        width_px: u32,
    ) -> Result<RenderedPage, EngineError> {
        let id = doc_id.to_owned();
        let image = self
            .call(Priority::Background, move |s| {
                render::thumbnail(s.doc(&id)?, index, width_px)
            })
            .await?;
        self.store(doc_id, format!("t{index}-{width_px}"), image, false)
            .await
    }

    /// PNG encoding runs off the engine thread, so the next page can render meanwhile.
    async fn store(
        &self,
        doc_id: &str,
        key: String,
        image: image::RgbImage,
        evictable: bool,
    ) -> Result<RenderedPage, EngineError> {
        let (cache, id) = (Arc::clone(&self.cache), doc_id.to_owned());
        tokio::task::spawn_blocking(move || cache.put(&id, &key, &image, evictable))
            .await
            .map_err(|e| EngineError::Cache(e.to_string()))?
    }

    /// After the pages: links can come a moment later than the picture.
    pub async fn page_links(
        &self,
        doc_id: &str,
        index: u32,
    ) -> Result<Vec<links::PageLink>, EngineError> {
        let id = doc_id.to_owned();
        self.call(Priority::Background, move |s| {
            links::of_page(s.doc(&id)?, index)
        })
        .await
    }

    pub async fn page_count(&self, doc_id: &str) -> Result<u32, EngineError> {
        let id = doc_id.to_owned();
        self.call(Priority::Urgent, move |s| {
            Ok(s.doc(&id)?.pages().len().max(0) as u32)
        })
        .await
    }

    pub async fn close(&self, doc_id: &str) -> Result<(), EngineError> {
        fn forget<T>(last: &Last<T>, doc_id: &str) {
            let mut last = last.lock().unwrap_or_else(PoisonError::into_inner);
            last.take_if(|(id, _)| id == doc_id);
        }
        forget(&self.prepared, doc_id);
        forget(&self.images, doc_id);
        let id = doc_id.to_owned();
        let cache = Arc::clone(&self.cache);
        self.call(Priority::Urgent, move |s| {
            s.docs.remove(&id);
            cache.remove_doc(&id);
            Ok(())
        })
        .await
    }
}

fn run(queue: &SharedQueue, mut state: State) {
    let (lock, ready) = &**queue;
    loop {
        let task = {
            let mut q = lock.lock().unwrap_or_else(PoisonError::into_inner);
            loop {
                if let Some(t) = q.urgent.pop_front().or_else(|| q.background.pop_front()) {
                    break t;
                }
                q = ready.wait(q).unwrap_or_else(PoisonError::into_inner);
            }
        };
        task(&mut state);
    }
}

#[cfg(test)]
mod tests;
