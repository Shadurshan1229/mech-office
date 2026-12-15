//! Writes page plans and splits to disk. Runs on worker threads, not the engine thread, so
//! pages keep rendering while a file is being saved.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, PoisonError};

use lopdf::Document;
use serde::{Deserialize, Serialize};

use super::cache::RenderedPage;
use super::compress::{CompressOptions, Prepared};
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

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Estimate {
    pub est_bytes: u64,
    pub image_count: usize,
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
            sources.push(self.load_source(id, repair)?);
        }
        Ok(sources)
    }

    fn load_source(&self, id: &str, repair: bool) -> Result<Source, EngineError> {
        let id = id.to_owned();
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
        Ok(source)
    }

    /// The document as the compress tool needs it, read on first use.
    fn prepare(&self, doc_id: &str) -> Result<Arc<Prepared>, EngineError> {
        let slot = || self.prepared.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some((id, prepared)) = &*slot()
            && id == doc_id
        {
            return Ok(Arc::clone(prepared));
        }
        let prepared = Arc::new(Prepared::new(self.load_source(doc_id, false)?));
        *slot() = Some((doc_id.to_owned(), Arc::clone(&prepared)));
        Ok(prepared)
    }

    /// Draws a one-page PDF at one pixel per point.
    fn draw(&self, bytes: Vec<u8>) -> Option<image::RgbImage> {
        self.draw_page(bytes, 1.0).ok()
    }

    fn draw_page(&self, bytes: Vec<u8>, scale: f32) -> Result<image::RgbImage, EngineError> {
        self.call_blocking(move |state| {
            let doc = state
                .pdfium
                .load_pdf_from_byte_vec(bytes, None)
                .map_err(|e| EngineError::Render(e.to_string()))?;
            super::render::page(&doc, 0, scale)
        })
    }

    /// The file behind a document, if it is unchanged on disk and its author allows changes.
    fn modifiable(&self, doc_id: &str) -> Result<SourceFile, EngineError> {
        let id = doc_id.to_owned();
        let source = self.call_blocking(move |s| {
            let doc = s.docs.get(&id).ok_or(EngineError::DocumentClosed)?;
            Ok(doc.file.clone())
        })?;
        check_source(&source)?;
        if !source.can_modify {
            return Err(EngineError::Restricted(source.name()));
        }
        Ok(source)
    }

    /// Expected size of a compressed copy, and how many images the document has.
    pub fn estimate_compress(
        &self,
        doc_id: &str,
        options: CompressOptions,
    ) -> Result<Estimate, EngineError> {
        self.modifiable(doc_id)?;
        let prepared = self.prepare(doc_id)?;
        Ok(Estimate {
            est_bytes: prepared.estimate(options, &|bytes| self.draw(bytes))?,
            image_count: prepared.image_count,
        })
    }

    /// Shows a page the way it will look after compression. `scale` is pixels per PDF point.
    pub fn preview_compressed(
        &self,
        doc_id: &str,
        index: u32,
        scale: f32,
        options: CompressOptions,
    ) -> Result<RenderedPage, EngineError> {
        let key = format!(
            "c{index}-{:.0}-{}-{}-{}",
            scale * 1000.0,
            options.dpi.unwrap_or(0),
            options.quality.unwrap_or(0),
            options.grayscale
        );
        if let Some(hit) = self.cache.get(doc_id, &key) {
            return Ok(hit);
        }
        let bytes = self
            .prepare(doc_id)?
            .page(index, options, &|bytes| self.draw(bytes))?;
        let image = self.draw_page(bytes, scale)?;
        self.cache.put(doc_id, &key, &image, true)
    }

    /// Writes a compressed copy. `None` if it would not be smaller; nothing is saved then.
    pub fn compress_pdf(
        &self,
        doc_id: &str,
        options: CompressOptions,
        out_path: &Path,
        progress: Progress,
    ) -> Result<Option<PathBuf>, EngineError> {
        let folder = out_path.parent().ok_or(EngineError::FolderMissing)?;
        let name = file_name(out_path)?;
        let source = self.modifiable(doc_id)?;

        // As with merge: if the result looks wrong, start once more from PDFium's clean copy.
        for repair in [false, true] {
            progress(0.0, "Reading file")?;
            let prepared = if repair {
                Arc::new(Prepared::new(self.load_source(doc_id, true)?))
            } else {
                self.prepare(doc_id)?
            };
            let mut doc = prepared.compress(options, &|bytes| self.draw(bytes), &|done| {
                progress(0.05 + 0.75 * done, "Compressing images")
            })?;
            progress(0.8, "Saving")?;
            let file = Pending::write(folder, |w| structure::save(&mut doc, w))?;
            drop(doc);
            progress(0.9, "Checking")?;
            match self.check_compressed(file.path(), doc_id, options.grayscale) {
                Ok(()) => {
                    let size = fs::metadata(file.path()).map_err(EngineError::from_file_io)?;
                    if size.len() >= source.size_bytes {
                        return Ok(None);
                    }
                    return file.publish(&name).map(Some);
                }
                Err(EngineError::CheckFailed) if !repair => {}
                Err(e) => return Err(e),
            }
        }
        Err(EngineError::CheckFailed)
    }

    /// Reopens a compressed file: same pages, same sizes, and a sample of pages that still look
    /// like the original.
    fn check_compressed(&self, path: &Path, doc_id: &str, gray: bool) -> Result<(), EngineError> {
        const SAMPLE: usize = 20;
        let (path, id) = (path.to_owned(), doc_id.to_owned());
        self.call_blocking(move |state| {
            let failed = |_| EngineError::CheckFailed;
            let copy = state
                .pdfium
                .load_pdf_from_file(&path, None)
                .map_err(|_| EngineError::CheckFailed)?;
            let original = state.doc(&id)?;
            let sizes = super::render::page_sizes(&copy).map_err(failed)?;
            let expected = super::render::page_sizes(original)?;
            let same = |(a, b): (&[f32; 2], &[f32; 2])| {
                (a[0] - b[0]).abs() <= 1.0 && (a[1] - b[1]).abs() <= 1.0
            };
            if sizes.len() != expected.len() || !sizes.iter().zip(&expected).all(same) {
                return Err(EngineError::CheckFailed);
            }
            for index in (0..sizes.len()).step_by(sizes.len().div_ceil(SAMPLE)) {
                let width = (sizes[index][0] / 2.0).clamp(120.0, 600.0) as u32;
                let draw = |doc| super::render::thumbnail(doc, index as u32, width);
                let (Ok(before), Ok(after)) = (draw(original), draw(&copy)) else {
                    return Err(EngineError::CheckFailed);
                };
                if !looks_alike(&before, &after, gray) {
                    return Err(EngineError::CheckFailed);
                }
            }
            Ok(())
        })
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
    if !file.can_assemble {
        return Err(EngineError::Restricted(file.name()));
    }
    let meta = fs::metadata(&file.path).map_err(EngineError::from_file_io)?;
    if meta.len() != file.size_bytes || meta.modified().ok() != file.modified {
        return Err(EngineError::SourceChanged(file.name()));
    }
    Ok(())
}

/// Compares two drawings tile by tile, so one missing picture on a large page is noticed.
/// JPEG noise averages out within a tile.
fn looks_alike(before: &image::RgbImage, after: &image::RgbImage, gray: bool) -> bool {
    const TILE: u32 = 16;
    const LIMIT: f32 = 24.0;
    if before.dimensions() != after.dimensions() {
        return false;
    }
    let average = |image: &image::RgbImage, x0: u32, y0: u32| -> [f32; 3] {
        let mut sum = [0.0; 3];
        let mut count = 0.0;
        for y in y0..(y0 + TILE).min(image.height()) {
            for x in x0..(x0 + TILE).min(image.width()) {
                let p = image.get_pixel(x, y).0.map(f32::from);
                for (s, v) in sum.iter_mut().zip(p) {
                    *s += v;
                }
                count += 1.0;
            }
        }
        sum.map(|s| s / count)
    };
    let luma = |[r, g, b]: [f32; 3]| 0.3 * r + 0.59 * g + 0.11 * b;
    (0..before.height()).step_by(TILE as usize).all(|y| {
        (0..before.width()).step_by(TILE as usize).all(|x| {
            let (a, b) = (average(before, x, y), average(after, x, y));
            if gray {
                return (luma(a) - luma(b)).abs() < LIMIT;
            }
            a.iter().zip(b).all(|(a, b)| (a - b).abs() < LIMIT)
        })
    })
}
