//! Places pictures, such as a signature, on pages of a copy of the document.
//!
//! Flattened, a picture becomes part of the page content. Otherwise it is a stamp annotation
//! that PDF programs can still move or delete. Everything else in the file stays as it is,
//! except existing digital signatures: those cannot stay valid once the file changes.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use image::{RgbImage, RgbaImage};
use lopdf::{Dictionary, Document, Object, ObjectId, Stream, dictionary};
use serde::Deserialize;

use super::Engine;
use super::compress::{array, deref, dict_of, field, number, ready_to_change, usage};
use super::convert::embed_png;
use super::error::EngineError;
use super::output::Pending;
use super::structure::{self, Source};
use super::write::{Progress, file_name, looks_alike};

/// One picture on one page.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Stamp {
    /// Which of the pictures.
    pub image: usize,
    /// 0-based.
    pub page: u32,
    /// `[x, y, width, height]` in points, from the top left corner of the page as shown.
    pub rect: [f32; 4],
}

/// How a page is turned and cut, to get from the page as shown to PDF coordinates.
#[derive(Clone, Copy, Debug)]
struct Frame {
    /// The visible part `[x0, y0, x1, y1]`.
    area: [f32; 4],
    /// Quarter turns clockwise.
    turns: i32,
    /// Width and height as shown.
    shown: [f32; 2],
}

impl Frame {
    fn new(doc: &Document, page: &Dictionary, shown: [f32; 2]) -> Self {
        let rect = |key: &[u8]| -> Option<[f32; 4]> {
            let b: Vec<f32> = array(doc, page, key)
                .iter()
                .filter_map(|n| number(deref(doc, n)))
                .collect();
            let [a, b, c, d] = b.try_into().ok()?;
            let r = [a.min(c), b.min(d), a.max(c), b.max(d)];
            (r[2] > r[0] && r[3] > r[1]).then_some(r)
        };
        let media = rect(b"MediaBox").unwrap_or([0.0, 0.0, 612.0, 792.0]);
        let area = rect(b"CropBox")
            .map(|c| {
                [
                    c[0].max(media[0]),
                    c[1].max(media[1]),
                    c[2].min(media[2]),
                    c[3].min(media[3]),
                ]
            })
            .filter(|c| c[2] > c[0] && c[3] > c[1])
            .unwrap_or(media);
        let rotate = number(field(doc, page, b"Rotate")).unwrap_or(0.0) as i32;
        Self {
            area,
            turns: rotate.div_euclid(90).rem_euclid(4),
            shown,
        }
    }

    /// A point on the page as shown, in PDF coordinates.
    fn point(&self, x: f32, y: f32) -> (f32, f32) {
        let [x0, y0, x1, y1] = self.area;
        let (w, h) = (x1 - x0, y1 - y0);
        let (u, v) = (x / self.shown[0], y / self.shown[1]);
        match self.turns {
            1 => (x0 + v * w, y0 + u * h),
            2 => (x1 - u * w, y0 + v * h),
            3 => (x1 - v * w, y1 - u * h),
            _ => (x0 + u * w, y1 - v * h),
        }
    }

    /// Matrix that draws a picture upright into this box.
    fn matrix(&self, [x, y, w, h]: [f32; 4]) -> [f32; 6] {
        let origin = self.point(x, y + h);
        let right = self.point(x + w, y + h);
        let up = self.point(x, y);
        [
            right.0 - origin.0,
            right.1 - origin.1,
            up.0 - origin.0,
            up.1 - origin.1,
            origin.0,
            origin.1,
        ]
    }

    /// The box around it in PDF coordinates, lower left corner first.
    fn bounds(&self, [x, y, w, h]: [f32; 4]) -> [f32; 4] {
        let (a, b) = (self.point(x, y), self.point(x + w, y + h));
        [a.0.min(b.0), a.1.min(b.1), a.0.max(b.0), a.1.max(b.1)]
    }
}

fn draw(m: [f32; 6], name: &str) -> String {
    let [a, b, c, d, e, f] = m;
    format!("q {a} {b} {c} {d} {e} {f} cm /{name} Do Q\n")
}

/// How many `q` to put before the page's own content and how many `Q` after it, so that what
/// follows is drawn in plain page coordinates even if the page does not clean up after itself.
fn balance(doc: &Document, page: &Dictionary) -> (usize, usize) {
    let Some(content) = usage::contents(doc, page) else {
        return (1, 1);
    };
    let (mut depth, mut lowest) = (0_i64, 0_i64);
    usage::scan(&content, |op, _, _| match op {
        b"q" => depth += 1,
        b"Q" => {
            depth -= 1;
            lowest = lowest.min(depth);
        }
        _ => {}
    });
    let before = 1 - lowest;
    (before as usize, (before + depth) as usize)
}

/// A free name for a picture among the page's own.
fn free_name(taken: &Dictionary) -> String {
    (1..)
        .map(|n| format!("MechSign{n}"))
        .find(|name| !taken.has(name.as_bytes()))
        .unwrap_or_default()
}

/// Puts the stamps on the pages of `source`. `sizes` are the pages as shown, in points.
fn apply(
    source: Source,
    sizes: &[[f32; 2]],
    images: &[Vec<u8>],
    stamps: &[Stamp],
    flatten: bool,
) -> Result<Document, EngineError> {
    let pages: Vec<(ObjectId, Dictionary)> =
        source.pages().map(|(id, d)| (id, d.clone())).collect();
    let mut doc = source.into_doc();
    // Each picture goes into the file once, however many pages show it.
    let images: Vec<ObjectId> = images
        .iter()
        .map(|png| embed_png(&mut doc, png).ok_or(EngineError::NoInk))
        .collect::<Result<_, _>>()?;

    let mut by_page: HashMap<u32, Vec<(ObjectId, [f32; 4])>> = HashMap::new();
    for stamp in stamps {
        let image = *images.get(stamp.image).ok_or(EngineError::EmptyPlan)?;
        let [x, y, w, h] = stamp.rect;
        if ![x, y, w, h].iter().all(|v| v.is_finite()) || w <= 0.0 || h <= 0.0 {
            return Err(EngineError::EmptyPlan);
        }
        by_page
            .entry(stamp.page)
            .or_default()
            .push((image, stamp.rect));
    }
    for (index, list) in by_page {
        let missing = EngineError::PageOutOfRange(index.saturating_add(1));
        let (Some((id, page)), Some(size)) = (pages.get(index as usize), sizes.get(index as usize))
        else {
            return Err(missing);
        };
        let frame = Frame::new(&doc, page, *size);
        let changes = if flatten {
            into_content(&mut doc, page, &frame, &list)
        } else {
            as_annotations(&mut doc, *id, page, &frame, &list)
        };
        let Some(Object::Dictionary(page)) = doc.objects.get_mut(id) else {
            return Err(EngineError::Damaged);
        };
        for (key, value) in changes {
            page.set(key, value);
        }
    }
    ready_to_change(&mut doc);
    Ok(doc)
}

type Changes = Vec<(&'static str, Object)>;

fn into_content(
    doc: &mut Document,
    page: &Dictionary,
    frame: &Frame,
    list: &[(ObjectId, [f32; 4])],
) -> Changes {
    // Copies, because pages often share their resources.
    let mut resources = dict_of(doc, field(doc, page, b"Resources"))
        .cloned()
        .unwrap_or_default();
    let mut pictures = dict_of(doc, field(doc, &resources, b"XObject"))
        .cloned()
        .unwrap_or_default();
    let (before, after) = balance(doc, page);
    let mut content = format!("\n{}\n", "Q ".repeat(after));
    for (image, rect) in list {
        let name = free_name(&pictures);
        content.push_str(&draw(frame.matrix(*rect), &name));
        pictures.set(name, *image);
    }
    resources.set("XObject", pictures);

    let own: Vec<Object> = match (page.get(b"Contents"), field(doc, page, b"Contents")) {
        (_, Object::Array(parts)) => parts.clone(),
        (Ok(reference @ Object::Reference(_)), Object::Stream(_)) => vec![reference.clone()],
        _ => Vec::new(),
    };
    let mut stream = |text: String| -> Object {
        let stream = Stream::new(Dictionary::new(), text.into_bytes());
        doc.add_object(stream).into()
    };
    let mut parts = vec![stream(format!("{}\n", "q ".repeat(before)))];
    parts.extend(own);
    parts.push(stream(content));
    vec![("Contents", parts.into()), ("Resources", resources.into())]
}

fn as_annotations(
    doc: &mut Document,
    page_id: ObjectId,
    page: &Dictionary,
    frame: &Frame,
    list: &[(ObjectId, [f32; 4])],
) -> Changes {
    let mut annotations = array(doc, page, b"Annots").to_vec();
    for (image, rect) in list {
        let bounds: Vec<Object> = frame.bounds(*rect).map(Object::from).to_vec();
        let look = Stream::new(
            dictionary! {
                "Type" => "XObject", "Subtype" => "Form", "BBox" => bounds.clone(),
                "Resources" => dictionary! { "XObject" => dictionary! { "I" => *image } },
            },
            draw(frame.matrix(*rect), "I").into_bytes(),
        );
        let look = doc.add_object(look);
        let annotation = dictionary! {
            "Type" => "Annot", "Subtype" => "Stamp", "Rect" => bounds, "P" => page_id,
            // Shown on paper too.
            "F" => 4,
            "NM" => Object::string_literal(uuid::Uuid::new_v4().to_string()),
            "AP" => dictionary! { "N" => look },
        };
        annotations.push(doc.add_object(annotation).into());
    }
    vec![("Annots", annotations.into())]
}

/// The pixels a stamp covers. Like PDFium, up to whole pixels on every side.
fn covered(page: &RgbImage, size: [f32; 2], [x, y, w, h]: [f32; 4]) -> [i64; 4] {
    let (sx, sy) = (
        page.width() as f32 / size[0],
        page.height() as f32 / size[1],
    );
    let (x0, y0) = ((x * sx).floor(), (y * sy).floor());
    let (x1, y1) = (((x + w) * sx).ceil(), ((y + h) * sy).ceil());
    [x0 as i64, y0 as i64, (x1 - x0) as i64, (y1 - y0) as i64]
}

/// The page with the pictures drawn on top, made without the PDF writer.
fn expected(page: &RgbImage, size: [f32; 2], stamps: &[(&RgbaImage, [f32; 4])]) -> RgbImage {
    let mut image = image::DynamicImage::from(page.clone()).into_rgba8();
    for (picture, rect) in stamps {
        let [x, y, w, h] = covered(page, size, *rect);
        let side = |v: i64| v.clamp(1, 4000) as u32;
        let small = image::imageops::thumbnail(*picture, side(w), side(h));
        image::imageops::overlay(&mut image, &small, x, y);
    }
    image::DynamicImage::from(image).into_rgb8()
}

/// How much two drawings of a page differ inside a box.
fn change(a: &RgbImage, b: &RgbImage, [x, y, w, h]: [i64; 4]) -> f64 {
    let side = |v: i64, end: u32| v.clamp(0, i64::from(end)) as u32;
    let mut sum = 0;
    for y in side(y, a.height())..side(y + h, a.height()) {
        for x in side(x, a.width())..side(x + w, a.width()) {
            let (a, b) = (a.get_pixel(x, y).0, b.get_pixel(x, y).0);
            sum += a
                .iter()
                .zip(b)
                .map(|(a, b)| u64::from(a.abs_diff(b)))
                .sum::<u64>();
        }
    }
    sum as f64
}

impl Engine {
    /// Saves a copy with pictures on its pages. `images` are PNG files.
    pub fn stamp_images(
        &self,
        doc_id: &str,
        images: &[Vec<u8>],
        stamps: &[Stamp],
        flatten: bool,
        out_path: &Path,
        progress: Progress,
    ) -> Result<PathBuf, EngineError> {
        if stamps.is_empty() {
            return Err(EngineError::EmptyPlan);
        }
        let folder = out_path.parent().ok_or(EngineError::FolderMissing)?;
        let name = file_name(out_path)?;
        self.modifiable(doc_id)?;
        let id = doc_id.to_owned();
        let sizes = self.call_blocking(move |s| super::render::page_sizes(s.doc(&id)?))?;
        let pictures: Vec<RgbaImage> = images
            .iter()
            .map(|png| {
                image::load_from_memory_with_format(png, image::ImageFormat::Png)
                    .map(image::DynamicImage::into_rgba8)
                    .map_err(|_| EngineError::NoInk)
            })
            .collect::<Result<_, _>>()?;

        // As with merge: if the result looks wrong, start once more from PDFium's clean copy.
        let mut failure = EngineError::CheckFailed;
        for repair in [false, true] {
            progress(0.0, "Reading file")?;
            let source = self.read_source(doc_id, repair)?;
            progress(0.4, "Signing")?;
            let mut doc = apply(source, &sizes, images, stamps, flatten)?;
            progress(0.5, "Saving")?;
            let file = Pending::write(folder, |w| structure::save(&mut doc, w))?;
            drop(doc);
            progress(0.8, "Checking")?;
            match self.check_stamped(file.path(), doc_id, &sizes, &pictures, stamps) {
                Ok(()) => return file.publish(&name),
                Err(e @ (EngineError::CheckFailed | EngineError::Damaged)) => failure = e,
                Err(e) => return Err(e),
            }
        }
        Err(failure)
    }

    /// Reopens the new file: same pages, and the pictures are where the user put them.
    fn check_stamped(
        &self,
        path: &Path,
        doc_id: &str,
        sizes: &[[f32; 2]],
        pictures: &[RgbaImage],
        stamps: &[Stamp],
    ) -> Result<(), EngineError> {
        const SAMPLE: usize = 12;
        let mut pages: Vec<u32> = stamps.iter().map(|s| s.page).collect();
        pages.sort_unstable();
        pages.dedup();
        let step = pages.len().div_ceil(SAMPLE);
        let sample: Vec<u32> = pages.into_iter().step_by(step).collect();

        let (path, id, count) = (path.to_owned(), doc_id.to_owned(), sizes.len());
        let widths: Vec<(u32, u32)> = sample
            .iter()
            .map(|p| (*p, (sizes[*p as usize][0]).clamp(200.0, 1000.0) as u32))
            .collect();
        let drawn = self.call_blocking(move |state| {
            let copy = state
                .pdfium
                .load_pdf_from_file(&path, None)
                .map_err(|_| EngineError::CheckFailed)?;
            if copy.pages().len() as usize != count {
                return Err(EngineError::CheckFailed);
            }
            let original = state.doc(&id)?;
            let draw = |doc, index, width| {
                super::render::thumbnail(doc, index, width).map_err(|_| EngineError::CheckFailed)
            };
            widths
                .iter()
                .map(|(i, width)| Ok((draw(original, *i, *width)?, draw(&copy, *i, *width)?)))
                .collect::<Result<Vec<_>, EngineError>>()
        })?;
        for (index, (before, after)) in sample.iter().zip(drawn) {
            let here: Vec<(&RgbaImage, [f32; 4])> = stamps
                .iter()
                .filter(|s| s.page == *index)
                .map(|s| (&pictures[s.image], s.rect))
                .collect();
            let want = expected(&before, sizes[*index as usize], &here);
            // Solid edges may be a pixel off, which is a lot in a small tile. Thin strokes are
            // very little in one, so whether the ink arrived is measured on its own.
            let arrived = here.iter().all(|(_, rect)| {
                let area = covered(&before, sizes[*index as usize], *rect);
                change(&before, &after, area) >= 0.5 * change(&before, &want, area)
            });
            if !arrived || !looks_alike(&want, &after, false, 45.0) {
                return Err(EngineError::CheckFailed);
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests;
