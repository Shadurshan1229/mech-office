//! MECH Office Grid: workbooks that are open for editing (ADR-021). IronCalc keeps the cells and
//! calculates, the window draws what is in view and asks for the rest. The file that was opened is
//! only ever read.

mod book;
mod check;
mod export;
mod import;
#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Instant;

use serde::Serialize;
use tauri::{AppHandle, State};

use crate::engine::error::EngineError;
use crate::engine::output::{Pending, file_name};
use crate::jobs::JobResult;
use crate::markdown::{export_markdown_pdf, off_main, result};
use crate::office::{self, SavedFile};
use book::{Book, Cells, Clip, Edit, Info, Picked, Place, Range, Toward};
use export::Layout;

type Shared = Arc<Mutex<Book>>;

/// The open workbooks, by a name that the window makes up.
#[derive(Default)]
pub struct Workbooks {
    books: Mutex<HashMap<String, Shared>>,
    /// The cells that were copied last, for all workbooks.
    clip: Arc<Mutex<Option<Clip>>>,
}

fn lock<T>(of: &Mutex<T>) -> MutexGuard<'_, T> {
    of.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Workbooks {
    /// Off the main thread, and one after the other for the same workbook.
    async fn with<T: Send + 'static>(
        &self,
        book: &str,
        work: impl FnOnce(&mut Book) -> Result<T, EngineError> + Send + 'static,
    ) -> Result<T, EngineError> {
        let found = lock(&self.books).get(book).cloned();
        let found = found.ok_or(EngineError::DocumentClosed)?;
        off_main(move || work(&mut lock(&found))).await
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Opened {
    /// What the file has and a saved copy will not have.
    lost: Vec<&'static str>,
    info: Info,
}

/// `draft` is the id of a document with unsaved work. Without a path and a draft, it is a new one.
#[tauri::command]
pub async fn grid_open(
    app: AppHandle,
    workbooks: State<'_, Workbooks>,
    book: String,
    path: Option<PathBuf>,
    draft: Option<String>,
) -> Result<Opened, EngineError> {
    let draft = draft.map(|id| office::draft_path(&app, &id)).transpose()?;
    let (opened, new) = off_main(move || {
        let mut lost = match &path {
            Some(path) => import::lost_contents(path),
            None => Vec::new(),
        };
        let model = match (&draft, &path) {
            (Some(draft), _) => import::draft(draft)?,
            (None, Some(path)) => {
                let (model, values_only) = import::open(path)?;
                if values_only {
                    lost = vec!["values"];
                }
                model
            }
            (None, None) => import::blank()?,
        };
        let new = Book::new(model);
        let info = new.info(new.first_sheet())?;
        Ok((Opened { lost, info }, new))
    })
    .await?;
    lock(&workbooks.books).insert(book, Arc::new(Mutex::new(new)));
    Ok(opened)
}

#[tauri::command]
pub fn grid_close(workbooks: State<'_, Workbooks>, book: String) {
    let closed = lock(&workbooks.books).remove(&book);
    // A large workbook takes a moment to clear away.
    std::thread::spawn(move || drop(closed));
}

#[tauri::command]
pub async fn grid_sheet(
    workbooks: State<'_, Workbooks>,
    book: String,
    sheet: u32,
) -> Result<Info, EngineError> {
    workbooks.with(&book, move |b| b.info(sheet)).await
}

#[tauri::command]
pub async fn grid_cells(
    workbooks: State<'_, Workbooks>,
    book: String,
    range: Range,
) -> Result<Cells, EngineError> {
    workbooks.with(&book, move |b| b.cells(range)).await
}

/// What the formula bar, the tools and the status bar say about a selection.
#[tauri::command]
pub async fn grid_pick(
    workbooks: State<'_, Workbooks>,
    book: String,
    cell: Place,
    range: Range,
) -> Result<Picked, EngineError> {
    workbooks.with(&book, move |b| b.pick(cell, range)).await
}

/// Where Ctrl with an arrow key goes.
#[tauri::command]
pub async fn grid_edge(
    workbooks: State<'_, Workbooks>,
    book: String,
    from: Place,
    toward: Toward,
) -> Result<Place, EngineError> {
    workbooks.with(&book, move |b| b.edge(from, toward)).await
}

#[tauri::command]
pub async fn grid_find(
    workbooks: State<'_, Workbooks>,
    book: String,
    text: String,
    from: Place,
    back: bool,
) -> Result<Option<Place>, EngineError> {
    workbooks
        .with(&book, move |b| b.find(&text, from, back))
        .await
}

#[tauri::command]
pub async fn grid_edit(
    workbooks: State<'_, Workbooks>,
    book: String,
    edit: Edit,
) -> Result<Info, EngineError> {
    workbooks.with(&book, move |b| b.edit(edit)).await
}

/// Returns the cells as text for other programs, and keeps them with their formulas and looks.
#[tauri::command]
pub async fn grid_copy(
    workbooks: State<'_, Workbooks>,
    book: String,
    range: Range,
    cut: bool,
) -> Result<String, EngineError> {
    let clip = Arc::clone(&workbooks.clip);
    let from = book.clone();
    workbooks
        .with(&book, move |b| {
            let copied = b.copy(range, cut, from)?;
            let text = copied.text.clone();
            *lock(&clip) = Some(copied);
            Ok(text)
        })
        .await
}

/// `text` is what the system's clipboard holds. If it is what was copied here last, formulas and
/// looks come along.
#[tauri::command]
pub async fn grid_paste(
    workbooks: State<'_, Workbooks>,
    book: String,
    range: Range,
    text: String,
    values: bool,
) -> Result<Info, EngineError> {
    let clip = Arc::clone(&workbooks.clip);
    let name = book.clone();
    workbooks
        .with(&book, move |b| {
            let mut clip = lock(&clip);
            let ours = clip
                .as_ref()
                .filter(|c| !values && c.book == name && c.is(&text));
            let cut = ours.is_some_and(|c| c.cut);
            let info = match ours {
                Some(copied) => b.paste(range, copied)?,
                None => b.paste_text(range, &text)?,
            };
            // Cut cells move once.
            if cut {
                *clip = None;
            }
            Ok(info)
        })
        .await
}

#[tauri::command]
pub async fn grid_save(
    workbooks: State<'_, Workbooks>,
    book: String,
    out_path: PathBuf,
    expected: Option<String>,
) -> Result<SavedFile, EngineError> {
    workbooks
        .with(&book, move |b| {
            let bytes = export::xlsx(b)?;
            office::save(&out_path, expected.as_deref(), |w| {
                export::write_all(w, &bytes)
            })
        })
        .await
}

#[tauri::command]
pub async fn grid_draft(
    app: AppHandle,
    workbooks: State<'_, Workbooks>,
    book: String,
    id: String,
) -> Result<(), EngineError> {
    let path = office::draft_path(&app, &id)?;
    workbooks
        .with(&book, move |b| {
            let bytes = export::draft(b);
            office::write_draft(&path, |w| export::write_all(w, &bytes))
        })
        .await
}

#[tauri::command]
pub async fn grid_export_csv(
    workbooks: State<'_, Workbooks>,
    job_id: String,
    book: String,
    sheet: u32,
    out_path: PathBuf,
) -> Result<JobResult, EngineError> {
    let started = Instant::now();
    workbooks
        .with(&book, move |b| {
            let folder = out_path.parent().ok_or(EngineError::FolderMissing)?;
            let name = out_path.file_name().ok_or(EngineError::FolderMissing)?;
            let path = Pending::write(folder, |w| export::csv(b, sheet, w))?
                .publish(&file_name(&name.to_string_lossy(), "csv"))?;
            result(job_id, path, started)
        })
        .await
}

#[tauri::command]
pub async fn grid_export_pdf(
    app: AppHandle,
    workbooks: State<'_, Workbooks>,
    job_id: String,
    book: String,
    title: String,
    layout: Layout,
    out_path: PathBuf,
) -> Result<JobResult, EngineError> {
    let paper = layout.paper();
    let content = workbooks
        .with(&book, move |b| export::print(b, title, &layout))
        .await?;
    export_markdown_pdf(app, job_id, content, paper, true, out_path).await
}
