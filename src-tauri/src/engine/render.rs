use pdfium_render::prelude::*;

use super::error::EngineError;

/// Longest side of any render, in pixels. Keeps extreme zoom or poster-size pages from
/// allocating gigabytes.
const MAX_SIDE_PX: f32 = 6000.0;

pub fn page_sizes(doc: &PdfDocument) -> Result<Vec<[f32; 2]>, EngineError> {
    (0..doc.pages().len())
        .map(|i| {
            let r = doc.pages().page_size(i).map_err(|_| EngineError::Damaged)?;
            Ok([r.width().value, r.height().value])
        })
        .collect()
}

/// Renders one page on white. `scale` is pixels per PDF point (1/72 inch).
pub fn page(doc: &PdfDocument, index: u32, scale: f32) -> Result<image::RgbImage, EngineError> {
    let [w, h] = page_size(doc, index)?;
    page_exact(doc, index, scale.min(MAX_SIDE_PX / w.max(h)))
}

fn page_size(doc: &PdfDocument, index: u32) -> Result<[f32; 2], EngineError> {
    i32::try_from(index)
        .ok()
        .and_then(|i| doc.pages().page_size(i).ok())
        .map(|r| [r.width().value, r.height().value])
        .ok_or(EngineError::PageOutOfRange(index.saturating_add(1)))
}

/// Like `page`, at any size. The caller makes sure it fits in memory.
pub fn page_exact(
    doc: &PdfDocument,
    index: u32,
    scale: f32,
) -> Result<image::RgbImage, EngineError> {
    let page = i32::try_from(index)
        .ok()
        .filter(|i| *i < doc.pages().len())
        .ok_or(EngineError::PageOutOfRange(index.saturating_add(1)))
        .and_then(|i| {
            doc.pages()
                .get(i)
                .map_err(|e| EngineError::Render(e.to_string()))
        })?;

    let (w, h) = (page.width().value, page.height().value);
    if !(w > 0.0 && h > 0.0 && scale.is_finite() && scale > 0.0) {
        return Err(EngineError::Render("the page has no size".into()));
    }
    let px = |pt: f32| ((pt * scale).round() as i32).max(1);

    let config = PdfRenderConfig::new()
        .set_fixed_size(px(w), px(h))
        .set_clear_color(PdfColor::WHITE)
        .render_annotations(true)
        .render_form_data(true);
    page.render_with_config(&config)
        .and_then(|bitmap| bitmap.as_image())
        .map(|img| img.into_rgb8())
        .map_err(|e| EngineError::Render(e.to_string()))
}

/// Renders one page at a fixed pixel width.
pub fn thumbnail(
    doc: &PdfDocument,
    index: u32,
    width_px: u32,
) -> Result<image::RgbImage, EngineError> {
    let [w, _] = page_size(doc, index)?;
    page(doc, index, width_px as f32 / w)
}
