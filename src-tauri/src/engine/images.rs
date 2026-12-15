//! Takes the images out of a PDF. "Original" gives back JPEG files byte for byte as they were
//! embedded; images the PDF stores as bare samples become PNG, which keeps every pixel.

use std::collections::{HashMap, HashSet};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::{Arc, PoisonError};

use lopdf::{Dictionary, Document, Object, ObjectId, Stream};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};

use super::Engine;
use super::cache::RenderedPage;
use super::compress::pixels::{self, Layout, MAX_PIXELS, Pixels};
use super::compress::usage;
use super::compress::{array, deref, dict_of, field, number, single_image};
use super::error::EngineError;
use super::output::{self, Batch};
use super::structure::Source;
use super::write::{Progress, check_unchanged};

/// An image that covers this much of its page counts as the page's background.
const BACKGROUND_AREA: f32 = 0.85;
const JPEG_QUALITY: u8 = 90;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageInfo {
    pub id: usize,
    /// First page it appears on, 1-based.
    pub page: u32,
    pub width_px: usize,
    pub height_px: usize,
    /// File type of the "Original" export: `jpg`, `jp2` or `png`.
    pub format: &'static str,
    /// Size as stored in the PDF.
    pub bytes: usize,
    /// An earlier image in the list has the same content.
    pub duplicate: bool,
    /// Fills its page, like a scan or a full-page picture.
    pub background: bool,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ImageFormat {
    Original,
    Png,
    Jpg,
}

/// One image to save. `{ext}` in the name becomes the file type.
#[derive(Clone, Debug, Deserialize)]
pub struct ImageExport {
    pub id: usize,
    pub name: String,
}

/// Draws a one-page PDF at one pixel per point.
type Draw<'a> = &'a (dyn Fn(Vec<u8>) -> Option<image::RgbImage> + Sync);

/// A document's images, read once.
pub struct ImageSet {
    source: Source,
    entries: Vec<(ObjectId, ImageInfo)>,
}

/// Decoded, ready to be written as PNG or JPG. Gray or RGB.
struct Picture {
    pixels: Pixels,
    /// One byte per pixel, 255 = solid.
    alpha: Option<Vec<u8>>,
    icc: Option<Vec<u8>>,
}

impl ImageSet {
    pub fn new(source: Source) -> Self {
        let doc = source.doc();
        let mut entries: Vec<(ObjectId, ImageInfo)> = Vec::new();
        let mut listed = HashSet::new();
        let mut contents: HashMap<u64, Vec<ObjectId>> = HashMap::new();
        for (index, page) in source.page_dicts().enumerate() {
            let used = usage::measure(doc, std::iter::once(page));
            let mut elsewhere: Vec<ObjectId> = used
                .unknown
                .iter()
                .filter(|id| !used.drawn.contains_key(id))
                .copied()
                .collect();
            elsewhere.sort_unstable();
            let area = page_area(doc, page);
            for id in used.order.iter().copied().chain(elsewhere) {
                let Some(Object::Stream(stream)) = doc.objects.get(&id) else {
                    continue;
                };
                let Some((width_px, height_px)) = pixels::size(doc, &stream.dict) else {
                    continue;
                };
                if !listed.insert(id) {
                    continue;
                }
                let alike = contents.entry(fingerprint(doc, stream)).or_default();
                let duplicate = alike
                    .iter()
                    .filter_map(|other| doc.objects.get(other)?.as_stream().ok())
                    .any(|other| same_image(doc, stream, other));
                alike.push(id);
                let background = used
                    .drawn
                    .get(&id)
                    .is_some_and(|d| d.width * d.height >= area * BACKGROUND_AREA);
                entries.push((
                    id,
                    ImageInfo {
                        id: entries.len(),
                        page: index as u32 + 1,
                        width_px,
                        height_px,
                        format: stored_format(doc, stream).unwrap_or("png"),
                        bytes: stream.content.len(),
                        duplicate,
                        background,
                    },
                ));
            }
        }
        Self { source, entries }
    }

    pub fn infos(&self) -> Vec<ImageInfo> {
        self.entries.iter().map(|(_, info)| info.clone()).collect()
    }

    fn stream(&self, id: usize) -> Option<(ObjectId, &Stream)> {
        let (object, _) = self.entries.get(id)?;
        let stream = self.source.doc().objects.get(object)?.as_stream().ok()?;
        Some((*object, stream))
    }

    /// The finished file and its extension.
    fn export(
        &self,
        id: usize,
        format: ImageFormat,
        draw: Draw,
    ) -> Option<(Vec<u8>, &'static str)> {
        let doc = self.source.doc();
        let (object, stream) = self.stream(id)?;
        let stored = || {
            let ext = stored_format(doc, stream)?;
            let bytes = pixels::stored_file(doc, stream)?;
            match (ext, bytes.get(..4)?) {
                ("jpg", [0xFF, 0xD8, ..]) => Some((bytes, "jpg")),
                // A bare codestream, without the JP2 file wrapper.
                ("jp2", [0xFF, 0x4F, 0xFF, 0x51]) => Some((bytes, "j2k")),
                ("jp2", _) => Some((bytes, "jp2")),
                _ => None,
            }
        };
        match format {
            ImageFormat::Original => stored().or_else(|| {
                let picture = self.picture(object, stream, draw)?;
                Some((picture.to_png()?, "png"))
            }),
            ImageFormat::Png => Some((self.picture(object, stream, draw)?.to_png()?, "png")),
            ImageFormat::Jpg => {
                // A JPEG that needs no change is kept: encoding it again only loses quality.
                let plain = !stream.dict.has(b"SMask")
                    && !stream.dict.has(b"Mask")
                    && !stream.dict.has(b"Decode")
                    && is_gray_or_rgb(doc, field(doc, &stream.dict, b"ColorSpace"));
                let kept = stored().filter(|(_, ext)| plain && *ext == "jpg");
                kept.or_else(|| {
                    let mut picture = self.picture(object, stream, draw)?;
                    picture.flatten(255);
                    Some((picture.to_jpg()?, "jpg"))
                })
            }
        }
    }

    /// Small version on a plain background, at most `side` pixels wide and high.
    fn thumbnail(&self, id: usize, side: usize, draw: Draw) -> Option<image::RgbImage> {
        let (object, stream) = self.stream(id)?;
        let mut picture = self.picture(object, stream, draw)?;
        let Pixels { width, height, .. } = picture.pixels;
        let scale = (side as f32 / width.max(height) as f32).min(1.0);
        let to = |n: usize| ((n as f32 * scale).round() as usize).max(1);
        if scale < 1.0 {
            picture.pixels = picture.pixels.shrink(to(width), to(height));
            picture.alpha = picture.alpha.map(|data| {
                let mask = Pixels {
                    width,
                    height,
                    layout: Layout::Gray,
                    data,
                    lossy: false,
                };
                mask.shrink(to(width), to(height)).data
            });
        }
        // White logos need something dark behind them.
        picture.flatten(if picture.is_light() { 64 } else { 255 });
        picture.into_rgb()
    }

    fn picture(&self, id: ObjectId, stream: &Stream, draw: Draw) -> Option<Picture> {
        let doc = self.source.doc();
        let space = field(doc, &stream.dict, b"ColorSpace");
        let exact = (is_gray_or_rgb(doc, space) && !stream.dict.has(b"Decode"))
            .then(|| pixels::decode(doc, stream))
            .flatten();
        let (pixels, icc) = match exact {
            Some(pixels) => {
                let icc = profile(doc, space, pixels.channels());
                (pixels, icc)
            }
            None => (drawn(doc, id, stream, draw)?, None),
        };
        let alpha = self.alpha(stream, &pixels, draw);
        Some(Picture { pixels, alpha, icc })
    }

    /// Transparency from a soft mask or a stencil mask.
    fn alpha(&self, stream: &Stream, pixels: &Pixels, draw: Draw) -> Option<Vec<u8>> {
        let doc = self.source.doc();
        let read = |key: &[u8]| {
            let Object::Reference(id) = stream.dict.get(key).ok()? else {
                return None;
            };
            let mask = doc.objects.get(id)?.as_stream().ok()?;
            Some((*id, mask))
        };
        let mask = if let Some((id, mask)) = read(b"SMask") {
            let exact = (!mask.dict.has(b"Decode"))
                .then(|| pixels::decode(doc, mask))
                .flatten()
                .filter(|p| p.layout == Layout::Gray);
            match exact {
                Some(mask) => mask,
                None => drawn(doc, id, mask, draw)?.into_gray(),
            }
        } else {
            // A stencil paints black where the image shows.
            let (id, mask) = read(b"Mask")?;
            let mut mask = drawn(doc, id, mask, draw)?.into_gray();
            mask.data.iter_mut().for_each(|v| *v = 255 - *v);
            mask
        };
        let (width, height) = (pixels.width, pixels.height);
        let data = if (mask.width, mask.height) == (width, height) {
            mask.data
        } else if mask.width >= width && mask.height >= height {
            mask.shrink(width, height).data
        } else {
            let at = |x: usize, y: usize| {
                mask.data[y * mask.height / height * mask.width + x * mask.width / width]
            };
            (0..height)
                .flat_map(|y| (0..width).map(move |x| (x, y)))
                .map(|(x, y)| at(x, y))
                .collect()
        };
        (data.len() == width * height && data.iter().any(|v| *v != 255)).then_some(data)
    }
}

impl Picture {
    /// Puts the picture on a plain gray or white background.
    fn flatten(&mut self, background: u8) {
        let Some(alpha) = self.alpha.take() else {
            return;
        };
        let n = self.pixels.channels();
        for (pixel, a) in self.pixels.data.chunks_exact_mut(n).zip(alpha) {
            for v in pixel {
                let a = u32::from(a);
                *v = ((u32::from(*v) * a + u32::from(background) * (255 - a) + 127) / 255) as u8;
            }
        }
    }

    fn is_light(&self) -> bool {
        let Some(alpha) = &self.alpha else {
            return false;
        };
        let n = self.pixels.channels();
        let (mut sum, mut weight) = (0u64, 0u64);
        for (pixel, a) in self.pixels.data.chunks_exact(n).zip(alpha) {
            sum += pixel.iter().map(|v| u64::from(*v)).sum::<u64>() / n as u64 * u64::from(*a);
            weight += u64::from(*a);
        }
        weight > 0 && sum / weight > 200
    }

    fn into_rgb(self) -> Option<image::RgbImage> {
        let data = match self.pixels.layout {
            Layout::Gray => self.pixels.data.iter().flat_map(|v| [*v; 3]).collect(),
            _ => self.pixels.data,
        };
        image::RgbImage::from_raw(self.pixels.width as u32, self.pixels.height as u32, data)
    }

    fn to_png(&self) -> Option<Vec<u8>> {
        encode_png(
            &self.pixels,
            self.alpha.as_deref(),
            self.icc.as_deref(),
            None,
        )
    }

    fn to_jpg(&self) -> Option<Vec<u8>> {
        encode_jpg(&self.pixels, JPEG_QUALITY, self.icc.as_deref(), None)
    }
}

pub fn encode_png(
    pixels: &Pixels,
    alpha: Option<&[u8]>,
    icc: Option<&[u8]>,
    dpi: Option<u16>,
) -> Option<Vec<u8>> {
    let (width, height, n) = (pixels.width, pixels.height, pixels.channels());
    let mut info = png::Info::with_size(width as u32, height as u32);
    info.bit_depth = png::BitDepth::Eight;
    info.color_type = match (pixels.layout, alpha) {
        (Layout::Gray, None) => png::ColorType::Grayscale,
        (Layout::Gray, Some(_)) => png::ColorType::GrayscaleAlpha,
        (Layout::Rgb, None) => png::ColorType::Rgb,
        (Layout::Rgb, Some(_)) => png::ColorType::Rgba,
        _ => return None,
    };
    info.icc_profile = icc.map(Into::into);
    info.pixel_dims = dpi.map(|dpi| {
        let per_metre = (f32::from(dpi) / 0.0254).round() as u32;
        png::PixelDimensions {
            xppu: per_metre,
            yppu: per_metre,
            unit: png::Unit::Meter,
        }
    });
    let joined;
    let mut data: &[u8] = &pixels.data;
    if let Some(alpha) = alpha {
        let pairs = data.chunks_exact(n).zip(alpha);
        joined = pairs
            .flat_map(|(p, a)| p.iter().copied().chain([*a]))
            .collect::<Vec<u8>>();
        data = &joined;
    }
    // Black and white pages take an eighth of the space with one bit per pixel.
    let bits;
    if info.color_type == png::ColorType::Grayscale && data.iter().all(|v| matches!(v, 0 | 255)) {
        info.bit_depth = png::BitDepth::One;
        let pack = |p: &[u8]| {
            let byte = p.iter().fold(0u8, |byte, v| byte << 1 | (*v & 1));
            byte << (8 - p.len())
        };
        bits = data
            .chunks_exact(width)
            .flat_map(|row| row.chunks(8).map(pack))
            .collect::<Vec<u8>>();
        data = &bits;
    }
    let mut out = Vec::new();
    let mut encoder = png::Encoder::with_info(&mut out, info).ok()?;
    encoder.set_compression(png::Compression::Balanced);
    let mut writer = encoder.write_header().ok()?;
    writer.write_image_data(data).ok()?;
    writer.finish().ok()?;
    Some(out)
}

pub fn encode_jpg(
    pixels: &Pixels,
    quality: u8,
    icc: Option<&[u8]>,
    dpi: Option<u16>,
) -> Option<Vec<u8>> {
    use jpeg_encoder::{ColorType, Encoder, PixelDensity, SamplingFactor};
    let color = match pixels.layout {
        Layout::Gray => ColorType::Luma,
        Layout::Rgb => ColorType::Rgb,
        _ => return None,
    };
    let width = u16::try_from(pixels.width).ok()?;
    let height = u16::try_from(pixels.height).ok()?;
    let mut out = Vec::new();
    let mut encoder = Encoder::new(&mut out, quality);
    if pixels.layout == Layout::Rgb {
        encoder.set_sampling_factor(SamplingFactor::R_4_4_4);
    }
    if let Some(dpi) = dpi {
        encoder.set_density(PixelDensity::dpi(dpi));
    }
    if let Some(icc) = icc {
        encoder.add_icc_profile(icc).ok()?;
    }
    encoder.encode(&pixels.data, width, height, color).ok()?;
    Some(out)
}

/// File type for images the PDF stores as a complete file.
fn stored_format(doc: &Document, stream: &Stream) -> Option<&'static str> {
    match pixels::filters(doc, &stream.dict).last()?.as_slice() {
        b"DCTDecode" | b"DCT" => Some("jpg"),
        b"JPXDecode" => Some("jp2"),
        _ => None,
    }
}

/// Colour spaces whose samples are gray or RGB values as they are.
fn is_gray_or_rgb(doc: &Document, space: &Object) -> bool {
    match space {
        Object::Name(n) => matches!(
            n.as_slice(),
            b"DeviceGray" | b"G" | b"CalGray" | b"DeviceRGB" | b"RGB" | b"CalRGB"
        ),
        Object::Array(a) => match a.first().map(|n| deref(doc, n).as_name()) {
            Some(Ok(b"CalGray" | b"CalRGB")) => true,
            Some(Ok(b"ICCBased")) => a
                .get(1)
                .and_then(|p| dict_of(doc, p))
                .and_then(|p| number(field(doc, p, b"N")))
                .is_some_and(|n| n == 1.0 || n == 3.0),
            _ => false,
        },
        _ => false,
    }
}

fn profile(doc: &Document, space: &Object, channels: usize) -> Option<Vec<u8>> {
    let Object::Array(a) = space else { return None };
    let Object::Stream(s) = deref(doc, a.get(1)?) else {
        return None;
    };
    let icc = s.get_plain_content().ok()?;
    icc_matches(&icc, channels).then_some(icc)
}

/// A colour profile made for images with this many channels.
pub fn icc_matches(icc: &[u8], channels: usize) -> bool {
    let space: &[u8] = match channels {
        1 => b"GRAY",
        3 => b"RGB ",
        4 => b"CMYK",
        _ => return false,
    };
    icc.len() > 128 && icc.get(16..20) == Some(space) && icc.get(36..40) == Some(b"acsp")
}

/// Lets PDFium turn any other image into gray or RGB, pixel for pixel.
fn drawn(doc: &Document, id: ObjectId, stream: &Stream, draw: Draw) -> Option<Pixels> {
    let (width, height) = pixels::size(doc, &stream.dict)?;
    if width.checked_mul(height)? > MAX_PIXELS {
        return None;
    }
    let image = draw(single_image(doc, id, width, height)?)?;
    let fits = (image.width() as usize, image.height() as usize) == (width, height);
    fits.then(|| Pixels::from_rgb(image))
}

fn page_area(doc: &Document, page: &Dictionary) -> f32 {
    let area = |key: &[u8]| {
        let sides: Vec<f32> = array(doc, page, key)
            .iter()
            .filter_map(|n| number(deref(doc, n)))
            .collect();
        let [x0, y0, x1, y1] = sides.try_into().ok()?;
        Some(((x1 - x0) * (y1 - y0)).abs()).filter(|a| *a > 0.0)
    };
    let unit = number(field(doc, page, b"UserUnit")).unwrap_or(1.0);
    let area = area(b"CropBox").or_else(|| area(b"MediaBox"));
    area.unwrap_or(f32::MAX) * unit * unit
}

fn mask_of<'a>(doc: &'a Document, stream: &'a Stream) -> Option<&'a Stream> {
    field(doc, &stream.dict, b"SMask").as_stream().ok()
}

fn fingerprint(doc: &Document, stream: &Stream) -> u64 {
    let mut hasher = DefaultHasher::new();
    stream.content.hash(&mut hasher);
    pixels::size(doc, &stream.dict).hash(&mut hasher);
    hasher.finish()
}

/// Same picture: content, shape, colours and transparency.
fn same_image(doc: &Document, a: &Stream, b: &Stream) -> bool {
    let mask = |s| mask_of(doc, s).map(|m| &m.content);
    let space = |s: &Stream| field(doc, &s.dict, b"ColorSpace").clone();
    a.content == b.content
        && pixels::size(doc, &a.dict) == pixels::size(doc, &b.dict)
        && pixels::filters(doc, &a.dict) == pixels::filters(doc, &b.dict)
        && mask(a) == mask(b)
        && same_space(doc, &space(a), &space(b))
}

/// Profiles are often stored once per image, so their content counts, not their number.
fn same_space(doc: &Document, a: &Object, b: &Object) -> bool {
    match (a, b) {
        (Object::Array(a), Object::Array(b)) => {
            a.len() == b.len()
                && a.iter()
                    .zip(b)
                    .all(|(a, b)| match (deref(doc, a), deref(doc, b)) {
                        (Object::Stream(a), Object::Stream(b)) => a.content == b.content,
                        (a, b) => a == b,
                    })
        }
        (a, b) => a == b,
    }
}

impl Engine {
    /// The images of a document, read on first use.
    fn image_set(&self, doc_id: &str) -> Result<Arc<ImageSet>, EngineError> {
        let (file, _) = self.source_file(doc_id)?;
        if !file.can_copy {
            return Err(EngineError::CopyRestricted(file.name()));
        }
        check_unchanged(&file)?;
        // Held while reading: the first previews all ask at once, and one reading is enough.
        let mut slot = self.images.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some((id, set)) = &*slot
            && id == doc_id
        {
            return Ok(Arc::clone(set));
        }
        *slot = None;
        *self.prepared.lock().unwrap_or_else(PoisonError::into_inner) = None;
        let set = Arc::new(ImageSet::new(self.read_source(doc_id, false)?));
        *slot = Some((doc_id.to_owned(), Arc::clone(&set)));
        Ok(set)
    }

    fn draw_exact(&self, bytes: Vec<u8>) -> Option<image::RgbImage> {
        self.call_blocking(move |state| {
            let doc = state
                .pdfium
                .load_pdf_from_byte_vec(bytes, None)
                .map_err(|e| EngineError::Render(e.to_string()))?;
            super::render::page_exact(&doc, 0, 1.0)
        })
        .ok()
    }

    pub fn list_images(&self, doc_id: &str) -> Result<Vec<ImageInfo>, EngineError> {
        Ok(self.image_set(doc_id)?.infos())
    }

    pub fn preview_image(
        &self,
        doc_id: &str,
        id: usize,
        side: usize,
    ) -> Result<RenderedPage, EngineError> {
        let image = self
            .image_set(doc_id)?
            .thumbnail(id, side.clamp(32, 1024), &|bytes| self.draw_exact(bytes))
            .ok_or_else(|| EngineError::Render("this image cannot be read".into()))?;
        self.cache
            .put(doc_id, &format!("i{id}-{side}"), &image, false)
    }

    /// Saves images as files, into `out_dir` or a new folder inside it.
    pub fn export_images(
        &self,
        doc_id: &str,
        images: &[ImageExport],
        format: ImageFormat,
        out_dir: &Path,
        new_folder: Option<&str>,
        progress: Progress,
    ) -> Result<Vec<PathBuf>, EngineError> {
        if images.is_empty() {
            return Err(EngineError::EmptyPlan);
        }
        progress(0.0, "Reading file")?;
        let set = self.image_set(doc_id)?;
        let mut batch = Batch::new(out_dir, new_folder)?;
        let mut done = 0;
        // In small groups: decoded images are big, and the user can cancel in between.
        for group in images.chunks(rayon::current_num_threads().clamp(2, 8)) {
            progress(
                done as f32 / images.len() as f32,
                &format!("Image {} of {}", done + 1, images.len()),
            )?;
            let files: Vec<_> = group
                .par_iter()
                .map(|image| set.export(image.id, format, &|bytes| self.draw_exact(bytes)))
                .collect();
            for (image, file) in group.iter().zip(files) {
                let Some((bytes, ext)) = file else {
                    let page = set.entries.get(image.id).map_or(0, |(_, i)| i.page);
                    return Err(EngineError::ImageUnreadable(page));
                };
                batch.add(&output::file_name(&image.name, ext), &bytes)?;
            }
            done += group.len();
        }
        Ok(batch.finish())
    }
}

#[cfg(test)]
mod tests;
