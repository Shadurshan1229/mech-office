//! Writes page plans and splits to disk. Runs on worker threads, not the engine thread, so
//! pages keep rendering while a file is being saved.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use lopdf::Document;
use serde::Deserialize;

use super::error::EngineError;
use super::output::{self, Pending};
use super::structure::{self, PlanOptions, PlannedPage, Source};
use super::{Engine, SourceFile};

/// One output page, as sent by the UI (`PageRef` in DATA_MODELS.md).
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageRef {
    pub source_doc_id: String,
    pub source_index: u32,
    pub rotation: i32,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteOptions {
    pub keep_bookmarks_and_links: bool,
    pub bookmark_per_file: bool,
    pub normalize_a4: bool,
    /// Files attached to the source document.
    pub keep_attachments: bool,
}

/// One file made by a split. Pages are 1-based and inclusive, as shown to the user.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitPart {
    pub start: u32,
    pub end: u32,
    pub name: String,
}

type Progress<'a> = &'a dyn Fn(f32, &str) -> Result<(), EngineError>;

impl Engine {
    /// Writes `pages` as one new PDF. Returns where it was saved, which differs from
    /// `out_path` if that name was taken.
    pub fn write_page_plan(
        &self,
        pages: &[PageRef],
        out_path: &Path,
        options: WriteOptions,
        progress: Progress,
    ) -> Result<PathBuf, EngineError> {
        let folder = out_path.parent().ok_or(EngineError::FolderMissing)?;
        let name = file_name(out_path)?;

        let mut doc_ids: Vec<String> = Vec::new();
        let mut plan = Vec::with_capacity(pages.len());
        for p in pages {
            let source = doc_ids
                .iter()
                .position(|id| *id == p.source_doc_id)
                .unwrap_or_else(|| {
                    doc_ids.push(p.source_doc_id.clone());
                    doc_ids.len() - 1
                });
            plan.push(PlannedPage {
                source,
                index: p.source_index,
                rotation: p.rotation,
            });
        }
        let options = PlanOptions {
            keep_bookmarks: options.keep_bookmarks_and_links,
            keep_links: options.keep_bookmarks_and_links,
            bookmark_per_file: options.bookmark_per_file,
            normalize_a4: options.normalize_a4,
            keep_attachments: options.keep_attachments,
        };

        // If PDFium disagrees with the result, try once more from PDFium's own clean copy of
        // each source: it repairs some damage that the writer reads differently.
        let mut failure = EngineError::CheckFailed;
        for repair in [false, true] {
            let sources = self.load_sources(&doc_ids, repair, &|done| {
                progress(0.4 * done, "Reading files")
            })?;
            match self.write_checked(
                &sources,
                &doc_ids,
                &plan,
                options,
                folder,
                &|done, label| progress(0.4 + 0.6 * done, label),
            ) {
                Ok(file) => return file.publish(&name),
                Err(e @ (EngineError::CheckFailed | EngineError::Damaged)) => failure = e,
                Err(e) => return Err(e),
            }
        }
        Err(failure)
    }

    /// Writes one file per part. On failure or cancel, removes the parts already written.
    pub fn split_pdf(
        &self,
        doc_id: &str,
        parts: &[SplitPart],
        out_dir: &Path,
        new_folder: Option<&str>,
        keep_bookmarks: bool,
        progress: Progress,
    ) -> Result<Vec<PathBuf>, EngineError> {
        if parts.is_empty() {
            return Err(EngineError::EmptyPlan);
        }
        let doc_ids = [doc_id.to_owned()];
        let mut sources = self.load_sources(&doc_ids, false, &|_| progress(0.0, "Reading file"))?;
        let mut repaired = false;
        let options = PlanOptions {
            keep_bookmarks,
            keep_links: true,
            ..PlanOptions::default()
        };
        let folder = match new_folder {
            Some(name) => output::new_folder(out_dir, name)?,
            None => out_dir.to_owned(),
        };

        let mut written: Vec<PathBuf> = Vec::new();
        let mut run = || -> Result<(), EngineError> {
            for (i, part) in parts.iter().enumerate() {
                if part.start == 0 || part.start > part.end {
                    return Err(EngineError::EmptyPlan);
                }
                progress(
                    i as f32 / parts.len() as f32,
                    &format!("File {} of {}", i + 1, parts.len()),
                )?;
                let plan: Vec<PlannedPage> = (part.start - 1..part.end)
                    .map(|index| PlannedPage {
                        source: 0,
                        index,
                        rotation: 0,
                    })
                    .collect();
                // Only checks for cancel: progress counts whole files here.
                let quiet = |_: f32, _: &str| progress(i as f32 / parts.len() as f32, "Splitting");
                let mut file =
                    self.write_checked(&sources, &doc_ids, &plan, options, &folder, &quiet);
                if !repaired && matches!(file, Err(EngineError::CheckFailed | EngineError::Damaged))
                {
                    repaired = true;
                    sources = self.load_sources(&doc_ids, true, &|_| Ok(()))?;
                    file = self.write_checked(&sources, &doc_ids, &plan, options, &folder, &quiet);
                }
                written.push(file?.publish(&output::pdf_name(&part.name))?);
            }
            Ok(())
        };
        let result = run();
        if let Err(e) = result {
            for path in &written {
                let _ = fs::remove_file(path);
            }
            if new_folder.is_some() {
                // Only succeeds if empty, so nothing the user put there is lost.
                let _ = fs::remove_dir(&folder);
            }
            return Err(e);
        }
        Ok(written)
    }

    fn load_sources(
        &self,
        doc_ids: &[String],
        repair: bool,
        progress: &dyn Fn(f32) -> Result<(), EngineError>,
    ) -> Result<Vec<Source>, EngineError> {
        let mut sources = Vec::with_capacity(doc_ids.len());
        for (i, id) in doc_ids.iter().enumerate() {
            progress(i as f32 / doc_ids.len() as f32)?;
            let id = id.clone();
            let (file, page_count) = {
                let id = id.clone();
                self.call_blocking(move |s| {
                    let doc = s.docs.get(&id).ok_or(EngineError::DocumentClosed)?;
                    Ok((doc.file.clone(), doc.pdf.pages().len() as usize))
                })?
            };
            check_source(&file)?;
            let title = file
                .path
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_default();

            let direct = if repair {
                None
            } else {
                Document::load(&file.path)
                    .ok()
                    .and_then(|doc| Source::new(title.clone(), doc).ok())
                    .filter(|s| s.page_count() == page_count)
            };
            let source = match direct {
                Some(source) => source,
                None => {
                    let bytes = self.call_blocking(move |s| {
                        s.doc(&id)?
                            .save_to_bytes()
                            .map_err(|_| EngineError::Damaged)
                    })?;
                    let doc = Document::load_mem(&bytes).map_err(|_| EngineError::Damaged)?;
                    Source::new(title, doc)?
                }
            };
            if source.page_count() != page_count {
                return Err(EngineError::Damaged);
            }
            sources.push(source);
        }
        Ok(sources)
    }

    /// Builds, saves and verifies a file. It still has its temporary name afterwards.
    fn write_checked(
        &self,
        sources: &[Source],
        doc_ids: &[String],
        plan: &[PlannedPage],
        options: PlanOptions,
        folder: &Path,
        progress: Progress,
    ) -> Result<Pending, EngineError> {
        let total = plan.len() as f32;
        let mut doc = structure::build(sources, plan, options, |done| {
            progress(0.6 * done as f32 / total, "Building pages")
        })?;
        progress(0.6, "Saving")?;
        let file = Pending::write(folder, |w| structure::save(&mut doc, w))?;
        drop(doc);
        progress(0.9, "Checking")?;
        self.check(file.path(), doc_ids, plan, options.normalize_a4)?;
        Ok(file)
    }

    /// Reopens a finished file with PDFium and compares its pages with the plan.
    fn check(
        &self,
        path: &Path,
        doc_ids: &[String],
        plan: &[PlannedPage],
        resized: bool,
    ) -> Result<(), EngineError> {
        let (path, doc_ids, plan) = (path.to_owned(), doc_ids.to_vec(), plan.to_vec());
        self.call_blocking(move |state| {
            let result = state
                .pdfium
                .load_pdf_from_file(&path, None)
                .map_err(|_| EngineError::CheckFailed)?;
            let sizes = super::render::page_sizes(&result).map_err(|_| EngineError::CheckFailed)?;
            if sizes.len() != plan.len() {
                return Err(EngineError::CheckFailed);
            }
            if resized {
                return Ok(());
            }
            let mut expected: HashMap<usize, Vec<[f32; 2]>> = HashMap::new();
            for (i, id) in doc_ids.iter().enumerate() {
                expected.insert(i, super::render::page_sizes(state.doc(id)?)?);
            }
            for (page, got) in plan.iter().zip(&sizes) {
                let Some([w, h]) = expected[&page.source].get(page.index as usize).copied() else {
                    return Err(EngineError::CheckFailed);
                };
                let turned = page.rotation.rem_euclid(180) == 90;
                let want = if turned { [h, w] } else { [w, h] };
                if (want[0] - got[0]).abs() > 1.0 || (want[1] - got[1]).abs() > 1.0 {
                    return Err(EngineError::CheckFailed);
                }
            }
            Ok(())
        })
    }
}

fn file_name(path: &Path) -> Result<String, EngineError> {
    path.file_name()
        .map(|n| output::pdf_name(&n.to_string_lossy()))
        .ok_or(EngineError::FolderMissing)
}

/// Refuses files that are restricted, gone, or no longer what the user is looking at.
fn check_source(file: &SourceFile) -> Result<(), EngineError> {
    let name = || {
        file.path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default()
    };
    if !file.can_assemble {
        return Err(EngineError::Restricted(name()));
    }
    let meta = fs::metadata(&file.path).map_err(EngineError::from_file_io)?;
    if meta.len() != file.size_bytes || meta.modified().ok() != file.modified {
        return Err(EngineError::SourceChanged(name()));
    }
    Ok(())
}
