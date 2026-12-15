//! Images to PDF, and PDF pages to images.
//!
//! JPG and plain PNG data goes into the PDF as it is, without decoding, so nothing is lost and
//! large photos are quick. Photo metadata, such as where a picture was taken, stays out.

use std::path::{Path, PathBuf};

use flate2::{Compression, write::ZlibEncoder};
use image::metadata::Orientation;
use lopdf::{Dictionary, Document, Object, ObjectId, Stream, StringFormat, dictionary};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};

use super::Engine;
use super::cache::RenderedPage;
use super::compress::pixels::{self, Pixels};
use super::error::EngineError;
use super::images::{ImageFormat, encode_jpg, encode_png, icc_matches};
use super::output::{self, Batch, Pending};
use super::structure;
use super::write::{Progress, check_unchanged, file_name};

/// Cache folder for previews of images that are not in a PDF yet.
pub const IMAGES_DOC: &str = "images";
const A4: [f32; 2] = [595.276, 841.89];
/// Largest page image, in pixels. One of these takes about 600 MB while it is made.
const MAX_PAGE_PIXELS: f32 = 150_000_000.0;
/// Pages drawn before they are written together.
const GROUP_PIXELS: f32 = 60_000_000.0;
const JPEG_QUALITY: u8 = 90;

#[derive(Clone, Debug, Deserialize)]
pub struct ImageInput {
    pub path: PathBuf,
    /// Clockwise, on top of what the photo itself says about its orientation.
    pub rotation: i32,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Orient {
    Auto,
    Portrait,
    Landscape,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageSetup {
    /// A4 paper. Otherwise each page takes the shape of its image.
    pub a4: bool,
    pub orientation: Orient,
    pub margin_mm: f32,
}

/// An image file the user picked.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedImage {
    /// As shown: after the photo's own orientation.
    pub width_px: u32,
    pub height_px: u32,
    pub size_bytes: u64,
    pub preview_path: PathBuf,
}

/// Image data in a form PDF can hold.
struct Embedded {
    width: u32,
    height: u32,
    dict: Dictionary,
    data: Vec<u8>,
    /// Compressed opacity, one byte per pixel.
    alpha: Option<Vec<u8>>,
    icc: Option<(Vec<u8>, usize)>,
    orientation: Orientation,
}

impl Embedded {
    /// Width and height after turning.
    fn shown(&self, rotation: i32) -> (u32, u32) {
        let (_, turns) = placement(self.orientation, rotation);
        if turns % 2 == 1 {
            (self.height, self.width)
        } else {
            (self.width, self.height)
        }
    }

    /// Adds the picture, with its transparency and colour profile, to a document.
    fn insert(self, doc: &mut Document) -> ObjectId {
        let image = self;
        let mut dict = image.dict;
        dict.set("Type", "XObject");
        dict.set("Subtype", "Image");
        dict.set("Width", i64::from(image.width));
        dict.set("Height", i64::from(image.height));
        if let Some(alpha) = image.alpha {
            let params = dictionary! {
                "Predictor" => 15, "Colors" => 1, "BitsPerComponent" => 8, "Columns" => i64::from(image.width),
            };
            let mask = dictionary! {
                "Type" => "XObject", "Subtype" => "Image", "ColorSpace" => "DeviceGray",
                "Width" => i64::from(image.width), "Height" => i64::from(image.height),
                "BitsPerComponent" => 8, "Filter" => "FlateDecode", "DecodeParms" => params,
            };
            let mask = doc.add_object(Stream::new(mask, alpha).with_compression(false));
            dict.set("SMask", mask);
        }
        if let Some((icc, channels)) = image.icc {
            let profile = Stream::new(
                dictionary! { "N" => channels as i64, "Filter" => "FlateDecode" },
                pixels::deflate(&icc),
            );
            let space = vec!["ICCBased".into(), doc.add_object(profile).into()];
            // A palette keeps its own array, on top of the profile.
            match dict.get_mut(b"ColorSpace") {
                Ok(Object::Array(indexed)) => indexed[1] = Object::Array(space),
                _ => dict.set("ColorSpace", space),
            }
        }
        doc.add_object(Stream::new(dict, image.data).with_compression(false))
    }
}

/// Mirror first, then this many quarter turns clockwise.
fn placement(orientation: Orientation, rotation: i32) -> (bool, i32) {
    let (flip, turns) = match orientation {
        Orientation::NoTransforms => (false, 0),
        Orientation::FlipHorizontal => (true, 0),
        Orientation::Rotate180 => (false, 2),
        Orientation::FlipVertical => (true, 2),
        Orientation::Rotate90FlipH => (true, 3),
        Orientation::Rotate90 => (false, 1),
        Orientation::Rotate270FlipH => (true, 1),
        Orientation::Rotate270 => (false, 3),
    };
    (flip, (turns + rotation.div_euclid(90)).rem_euclid(4))
}

/// Matrix that draws an image into the box `[x, y, width, height]`.
fn matrix((flip, turns): (bool, i32), [x, y, w, h]: [f32; 4]) -> [f32; 6] {
    let place = |mut u: f32, mut v: f32| {
        if flip {
            u = 1.0 - u;
        }
        for _ in 0..turns {
            (u, v) = (v, 1.0 - u);
        }
        (x + u * w, y + v * h)
    };
    let (o, right, up) = (place(0.0, 0.0), place(1.0, 0.0), place(0.0, 1.0));
    [
        right.0 - o.0,
        right.1 - o.1,
        up.0 - o.0,
        up.1 - o.1,
        o.0,
        o.1,
    ]
}

/// Page size and image box in points.
fn layout(width: u32, height: u32, setup: PageSetup) -> ([f32; 2], [f32; 4]) {
    let (w, h) = (width as f32, height as f32);
    let landscape = match setup.orientation {
        Orient::Auto => w > h,
        Orient::Portrait => false,
        Orient::Landscape => true,
    };
    let fit = |[pw, ph]: [f32; 2]| (pw / w).min(ph / h);
    if !setup.a4 {
        // As large as an A4 sheet allows, but never more than one point per pixel.
        let sheet = if w > h { [A4[1], A4[0]] } else { A4 };
        let scale = fit(sheet).min(1.0);
        // PDF pages are at least 3 points wide.
        let page = [(w * scale).max(3.0), (h * scale).max(3.0)];
        return (page, [0.0, 0.0, page[0], page[1]]);
    }
    let page = if landscape { [A4[1], A4[0]] } else { A4 };
    let margin = (setup.margin_mm / 25.4 * 72.0).clamp(0.0, 200.0);
    let scale = fit([page[0] - 2.0 * margin, page[1] - 2.0 * margin]);
    let (iw, ih) = (w * scale, h * scale);
    let at = [(page[0] - iw) / 2.0, (page[1] - ih) / 2.0, iw, ih];
    (page, at)
}

struct Builder {
    doc: Document,
    pages: ObjectId,
    kids: Vec<Object>,
}

impl Builder {
    fn new() -> Self {
        let mut doc = Document::with_version("1.7");
        let pages = doc.new_object_id();
        Self {
            doc,
            pages,
            kids: Vec::new(),
        }
    }

    fn add(&mut self, image: Embedded, rotation: i32, setup: PageSetup) {
        let (shown_width, shown_height) = image.shown(rotation);
        let (page, at) = layout(shown_width, shown_height, setup);
        let m = matrix(placement(image.orientation, rotation), at);
        let image = image.insert(&mut self.doc);
        let doc = &mut self.doc;
        let content = format!(
            "{} {} {} {} {} {} cm /I Do",
            m[0], m[1], m[2], m[3], m[4], m[5]
        );
        let content = doc.add_object(Stream::new(Dictionary::new(), content.into_bytes()));
        let page = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => self.pages,
            "MediaBox" => vec![0.into(), 0.into(), page[0].into(), page[1].into()],
            "Resources" => dictionary! { "XObject" => dictionary! { "I" => image } },
            "Contents" => content,
        });
        self.kids.push(page.into());
    }

    fn finish(mut self) -> Document {
        let tree = dictionary! {
            "Type" => "Pages", "Count" => self.kids.len() as i64, "Kids" => self.kids,
        };
        self.doc.objects.insert(self.pages, tree.into());
        let root = self
            .doc
            .add_object(dictionary! { "Type" => "Catalog", "Pages" => self.pages });
        self.doc.trailer.set("Root", root);
        let id = Object::String(
            uuid::Uuid::new_v4().as_bytes().to_vec(),
            StringFormat::Hexadecimal,
        );
        self.doc.trailer.set("ID", vec![id.clone(), id]);
        self.doc
    }
}

fn read_image(path: &Path) -> Result<Embedded, EngineError> {
    let name = || {
        path.file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default()
    };
    let bytes = match heic_as_jpeg(path, &name)? {
        Some(bytes) => bytes,
        None => std::fs::read(path).map_err(|e| match EngineError::from_file_io(e) {
            EngineError::Damaged => EngineError::NotAnImage(name()),
            e => e,
        })?,
    };
    let image = if bytes.starts_with(&[0xFF, 0xD8]) {
        read_jpeg(&bytes)
    } else if bytes.starts_with(PNG_START) {
        read_png(&bytes)
    } else {
        None
    };
    image
        .filter(|i| i.width > 0 && i.height > 0)
        .ok_or_else(|| EngineError::NotAnImage(name()))
}

/// macOS converts HEIC with its own `sips` tool. `None` for files that are not HEIC.
fn heic_as_jpeg(path: &Path, name: &dyn Fn() -> String) -> Result<Option<Vec<u8>>, EngineError> {
    let heic = path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("heic") || e.eq_ignore_ascii_case("heif"));
    if !heic {
        return Ok(None);
    }
    if !cfg!(target_os = "macos") {
        return Err(EngineError::HeicUnsupported(name()));
    }
    // Checked first: `sips` does not say why it failed.
    std::fs::File::open(path).map_err(EngineError::from_file_io)?;
    let out = std::env::temp_dir().join(format!("mech-{}.jpg", uuid::Uuid::new_v4()));
    let status = std::process::Command::new("/usr/bin/sips")
        .args(["-s", "format", "jpeg", "-s", "formatOptions", "95"])
        .arg(path)
        .arg("--out")
        .arg(&out)
        .output();
    let bytes = std::fs::read(&out);
    let _ = std::fs::remove_file(&out);
    match (status, bytes) {
        (Ok(o), Ok(bytes)) if o.status.success() => Ok(Some(bytes)),
        _ => Err(EngineError::NotAnImage(name())),
    }
}

fn read_jpeg(bytes: &[u8]) -> Option<Embedded> {
    let mut decoder = jpeg_decoder::Decoder::new(bytes);
    decoder.read_info().ok()?;
    let info = decoder.info()?;
    let (space, channels) = match info.pixel_format {
        jpeg_decoder::PixelFormat::L8 => ("DeviceGray", 1),
        jpeg_decoder::PixelFormat::RGB24 => ("DeviceRGB", 3),
        jpeg_decoder::PixelFormat::CMYK32 => ("DeviceCMYK", 4),
        jpeg_decoder::PixelFormat::L16 => return None,
    };
    let (data, adobe) = clean_jpeg(bytes)?;
    let mut dict = dictionary! {
        "ColorSpace" => space, "BitsPerComponent" => 8, "Filter" => "DCTDecode",
    };
    if channels == 4 && adobe {
        // Adobe programs store CMYK JPEGs inverted.
        let decode: Vec<Object> = [1, 0].repeat(4).into_iter().map(Object::from).collect();
        dict.set("Decode", decode);
    }
    Some(Embedded {
        width: info.width.into(),
        height: info.height.into(),
        dict,
        data,
        alpha: None,
        icc: decoder
            .icc_profile()
            .filter(|icc| icc_matches(icc, channels))
            .map(|icc| (icc, channels)),
        orientation: decoder
            .exif_data()
            .and_then(Orientation::from_exif_chunk)
            .unwrap_or(Orientation::NoTransforms),
    })
}

/// The JPEG without metadata (place, camera, thumbnails) and without anything after its end.
/// Image data is not touched. Also tells whether Adobe's marker is there.
fn clean_jpeg(bytes: &[u8]) -> Option<(Vec<u8>, bool)> {
    let mut out = Vec::with_capacity(bytes.len());
    out.extend_from_slice(bytes.get(..2)?);
    let mut adobe = false;
    let mut i = 2;
    loop {
        // Image data, after the first scan header. Everything up to the next marker is kept.
        let start = i;
        while !(*bytes.get(i)? == 0xFF && !matches!(*bytes.get(i + 1)?, 0x00 | 0xFF | 0xD0..=0xD7))
        {
            i += 1;
        }
        out.extend_from_slice(&bytes[start..i]);
        let marker = bytes[i + 1];
        if marker == 0xD9 {
            out.extend_from_slice(&[0xFF, 0xD9]);
            return Some((out, adobe));
        }
        let length = usize::from(u16::from_be_bytes([*bytes.get(i + 2)?, *bytes.get(i + 3)?]));
        let segment = bytes.get(i..i + 2 + length.max(2))?;
        let is_adobe = marker == 0xEE && segment.get(4..9) == Some(b"Adobe");
        adobe |= is_adobe;
        // JFIF and Adobe say how to read the colours. Other application data and comments go.
        if is_adobe || marker == 0xE0 || !matches!(marker, 0xE1..=0xEF | 0xFE) {
            out.extend_from_slice(segment);
        }
        i += segment.len();
    }
}

/// Adds a PNG to a document as a picture. `None` if it cannot be read.
pub(super) fn embed_png(doc: &mut Document, bytes: &[u8]) -> Option<ObjectId> {
    let image = bytes.starts_with(PNG_START).then(|| read_png(bytes))??;
    Some(image.insert(doc))
}

const PNG_START: &[u8] = b"\x89PNG\r\n\x1a\n";

fn read_png(bytes: &[u8]) -> Option<Embedded> {
    let mut data = Vec::new();
    let mut palette: &[u8] = &[];
    let mut icc = None;
    let mut header: &[u8] = &[];
    let (mut transparent, mut complete) = (false, false);
    let mut rest = &bytes[PNG_START.len()..];
    while !complete {
        let length = u32::from_be_bytes(rest.get(..4)?.try_into().ok()?) as usize;
        let body = rest.get(8..8usize.checked_add(length)?)?;
        match &rest[4..8] {
            b"IHDR" => header = body,
            b"PLTE" => palette = body,
            b"tRNS" => transparent = true,
            b"iCCP" => icc = png_profile(body),
            b"IDAT" => data.extend_from_slice(body),
            b"IEND" => complete = true,
            _ => {}
        }
        rest = rest.get(12 + length..).unwrap_or_default();
    }
    let [
        w0,
        w1,
        w2,
        w3,
        h0,
        h1,
        h2,
        h3,
        bits,
        color,
        _,
        _,
        interlaced,
    ] = *header
    else {
        return None;
    };
    let width = u32::from_be_bytes([w0, w1, w2, w3]);
    let height = u32::from_be_bytes([h0, h1, h2, h3]);
    let channels: usize = if color == 0 || color == 4 { 1 } else { 3 };
    let icc = icc
        .filter(|icc| icc_matches(icc, channels))
        .map(|icc| (icc, channels));
    let device = if channels == 1 {
        "DeviceGray"
    } else {
        "DeviceRGB"
    };
    let orientation = Orientation::NoTransforms;

    if matches!(color, 0 | 2 | 3) && !transparent && interlaced == 0 {
        // PDF uses the same compression and row filters.
        let space = if color == 3 {
            let last = (palette.len() / 3).checked_sub(1)? as i64;
            vec![
                "Indexed".into(),
                device.into(),
                last.into(),
                Object::String(palette.to_vec(), StringFormat::Hexadecimal),
            ]
            .into()
        } else {
            Object::from(device)
        };
        let colors: i64 = if color == 2 { 3 } else { 1 };
        let params = dictionary! {
            "Predictor" => 15, "Colors" => colors,
            "BitsPerComponent" => i64::from(bits), "Columns" => i64::from(width),
        };
        let dict = dictionary! {
            "ColorSpace" => space, "BitsPerComponent" => i64::from(bits),
            "Filter" => "FlateDecode", "DecodeParms" => params,
        };
        return Some(Embedded {
            width,
            height,
            dict,
            data,
            alpha: None,
            icc,
            orientation,
        });
    }

    // PDF keeps transparency in an image of its own, so this one has to be taken apart.
    let image = image::load_from_memory_with_format(bytes, image::ImageFormat::Png).ok()?;
    let (samples, alpha): (Vec<u8>, Vec<u8>) = if channels == 1 {
        let image = image.into_luma_alpha8();
        image.pixels().map(|p| (p[0], p[1])).unzip()
    } else {
        let image = image.into_rgba8();
        let colors = image.pixels().flat_map(|p| [p[0], p[1], p[2]]).collect();
        (colors, image.pixels().map(|p| p[3]).collect())
    };
    let stride = width as usize * channels;
    let params = dictionary! {
        "Predictor" => 15, "Colors" => channels as i64,
        "BitsPerComponent" => 8, "Columns" => i64::from(width),
    };
    let dict = dictionary! {
        "ColorSpace" => device, "BitsPerComponent" => 8,
        "Filter" => "FlateDecode", "DecodeParms" => params,
    };
    let see_through = alpha.iter().any(|a| *a != 255);
    Some(Embedded {
        width,
        height,
        dict,
        data: pack(&samples, stride, channels),
        alpha: see_through.then(|| pack(&alpha, width as usize, 1)),
        icc,
        orientation,
    })
}

/// PNG style rows, compressed at normal speed.
fn pack(data: &[u8], stride: usize, step: usize) -> Vec<u8> {
    use std::io::Write;
    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
    // Writing to memory does not fail.
    let _ = encoder.write_all(&pixels::png_filter(data, stride, step));
    encoder.finish().unwrap_or_default()
}

/// Profile name, a zero, the compression method, then the profile.
fn png_profile(body: &[u8]) -> Option<Vec<u8>> {
    use std::io::Read;
    let name = body.iter().position(|b| *b == 0)?;
    let mut icc = Vec::new();
    flate2::read::ZlibDecoder::new(body.get(name + 2..)?)
        .take(16 * 1024 * 1024)
        .read_to_end(&mut icc)
        .ok()?;
    Some(icc)
}

impl Engine {
    /// Reads an image file and makes its preview, drawn the way the PDF will show it.
    pub fn open_image(&self, path: &Path, side: u32) -> Result<PickedImage, EngineError> {
        let size = std::fs::metadata(path).map_err(EngineError::from_file_io)?;
        let image = read_image(path)?;
        let (width_px, height_px) = image.shown(0);
        let setup = PageSetup {
            a4: false,
            orientation: Orient::Auto,
            margin_mm: 0.0,
        };
        let ([w, h], _) = layout(width_px, height_px, setup);
        let mut builder = Builder::new();
        builder.add(image, 0, setup);
        let mut bytes = Vec::new();
        structure::save(&mut builder.finish(), &mut bytes)?;
        let preview = self.draw_page(bytes, side.clamp(32, 1024) as f32 / w.max(h))?;
        self.cache.add_doc(IMAGES_DOC)?;
        let key = uuid::Uuid::new_v4().to_string();
        let RenderedPage { path, .. } = self.cache.put(IMAGES_DOC, &key, &preview, false)?;
        Ok(PickedImage {
            width_px,
            height_px,
            size_bytes: size.len(),
            preview_path: path,
        })
    }

    pub fn images_to_pdf(
        &self,
        images: &[ImageInput],
        setup: PageSetup,
        out_path: &Path,
        progress: Progress,
    ) -> Result<PathBuf, EngineError> {
        if images.is_empty() {
            return Err(EngineError::EmptyPlan);
        }
        let folder = out_path.parent().ok_or(EngineError::FolderMissing)?;
        let name = file_name(out_path)?;
        let mut builder = Builder::new();
        let mut done = 0;
        for group in images.chunks(8) {
            progress(
                0.8 * done as f32 / images.len() as f32,
                &format!("Image {} of {}", done + 1, images.len()),
            )?;
            let read: Vec<_> = group.par_iter().map(|i| read_image(&i.path)).collect();
            for (input, image) in group.iter().zip(read) {
                builder.add(image?, input.rotation, setup);
            }
            done += group.len();
        }
        progress(0.8, "Saving")?;
        let file = Pending::write(folder, |w| structure::save(&mut builder.finish(), w))?;
        progress(0.95, "Checking")?;
        let (path, count) = (file.path().to_owned(), images.len());
        self.call_blocking(move |state| {
            let pages = state
                .pdfium
                .load_pdf_from_file(&path, None)
                .map_or(0, |doc| doc.pages().len() as usize);
            (pages == count)
                .then_some(())
                .ok_or(EngineError::CheckFailed)
        })?;
        file.publish(&name)
    }

    /// Saves pages as images. `pages` holds the 0-based page and the file name of each.
    #[allow(clippy::too_many_arguments)]
    pub fn pages_to_images(
        &self,
        doc_id: &str,
        pages: &[(u32, String)],
        format: ImageFormat,
        dpi: u16,
        out_dir: &Path,
        new_folder: Option<&str>,
        progress: Progress,
    ) -> Result<Vec<PathBuf>, EngineError> {
        if pages.is_empty() {
            return Err(EngineError::EmptyPlan);
        }
        let (file, _) = self.source_file(doc_id)?;
        if !file.can_copy {
            return Err(EngineError::CopyRestricted(file.name()));
        }
        check_unchanged(&file)?;
        let dpi = dpi.clamp(36, 1200);
        let scale = f32::from(dpi) / 72.0;
        let id = doc_id.to_owned();
        let sizes = self.call_blocking(move |s| super::render::page_sizes(s.doc(&id)?))?;
        let mut pixels = Vec::with_capacity(pages.len());
        for (index, _) in pages {
            let [w, h] = *sizes
                .get(*index as usize)
                .ok_or(EngineError::PageOutOfRange(index + 1))?;
            let count = w * scale * h * scale;
            // JPEG cannot store longer sides.
            let too_long = format == ImageFormat::Jpg && w.max(h) * scale > 65_000.0;
            if count > MAX_PAGE_PIXELS || too_long {
                return Err(EngineError::TooLarge(index + 1));
            }
            pixels.push(count);
        }

        let mut batch = Batch::new(out_dir, new_folder)?;
        let mut done = 0;
        while done < pages.len() {
            let mut group = Vec::new();
            let mut held = 0.0;
            while let Some((index, name)) = pages.get(done)
                && (group.is_empty() || held + pixels[done] <= GROUP_PIXELS)
                && group.len() < 8
            {
                progress(
                    done as f32 / pages.len() as f32,
                    &format!("Page {} of {}", done + 1, pages.len()),
                )?;
                let (id, index) = (doc_id.to_owned(), *index);
                let image = self
                    .call_blocking(move |s| super::render::page_exact(s.doc(&id)?, index, scale))?;
                group.push((index, name, image));
                held += pixels[done];
                done += 1;
            }
            let files: Vec<_> = group
                .into_par_iter()
                .map(|(index, name, image)| {
                    let pixels = Pixels::from_rgb(image);
                    let (bytes, ext) = if format == ImageFormat::Jpg {
                        (encode_jpg(&pixels, JPEG_QUALITY, None, Some(dpi)), "jpg")
                    } else {
                        (encode_png(&pixels, None, None, Some(dpi)), "png")
                    };
                    let bytes = bytes.ok_or(EngineError::TooLarge(index + 1))?;
                    Ok((output::file_name(name, ext), bytes))
                })
                .collect::<Result<_, EngineError>>()?;
            for (name, bytes) in files {
                batch.add(&name, &bytes)?;
            }
        }
        Ok(batch.finish())
    }
}

#[cfg(test)]
mod tests {
    use super::super::compress::pixels::Layout;
    use super::*;

    /// A picture whose corners differ: red, green / blue, white.
    fn corners(x: usize, y: usize) -> [u8; 3] {
        match (x < 20, y < 10) {
            (true, true) => [255, 0, 0],
            (false, true) => [0, 255, 0],
            (true, false) => [0, 0, 255],
            (false, false) => [255, 255, 255],
        }
    }

    fn sample() -> Pixels {
        Pixels {
            width: 40,
            height: 20,
            layout: Layout::Rgb,
            data: (0..800).flat_map(|i| corners(i % 40, i / 40)).collect(),
            lossy: false,
        }
    }

    #[test]
    fn photo_metadata_goes_and_image_data_stays() {
        let plain = sample().to_jpeg(90).unwrap();
        let secret = b"Exif\0\0GPS 6.9271 N 79.8612 E";
        let mut tagged = plain[..2].to_vec();
        tagged.extend([0xFF, 0xE1, 0, secret.len() as u8 + 2]);
        tagged.extend(secret);
        tagged.extend(&plain[2..]);
        tagged.extend(b"a hidden video after the end");
        assert_eq!(clean_jpeg(&tagged).unwrap().0, plain);
        assert!(clean_jpeg(&plain[..plain.len() - 2]).is_none(), "cut short");
    }

    #[test]
    fn every_photo_orientation_is_turned_like_the_image_crate_does() {
        let source = image::RgbImage::from_raw(40, 20, sample().data).unwrap();
        for exif in 1..=8 {
            let orientation = Orientation::from_exif(exif).unwrap();
            for rotation in [0, 90] {
                let mut expected = image::DynamicImage::from(source.clone());
                expected.apply_orientation(orientation);
                if rotation == 90 {
                    expected = expected.rotate90();
                }
                let expected = expected.into_rgb8();
                let (w, h) = expected.dimensions();
                let m = matrix(
                    placement(orientation, rotation),
                    [0.0, 0.0, w as f32, h as f32],
                );
                // Centre of each quarter of the picture, in image space (y up).
                for (x, y) in [(10, 5), (30, 5), (10, 15), (30, 15)] {
                    let (u, v) = (x as f32 / 40.0, 1.0 - y as f32 / 20.0);
                    let px = u * m[0] + v * m[2] + m[4];
                    let py = h as f32 - (u * m[1] + v * m[3] + m[5]);
                    let got = expected.get_pixel(px as u32, py as u32).0;
                    assert_eq!(got, corners(x, y), "exif {exif}, turned {rotation}");
                }
            }
        }
    }

    #[test]
    fn pages_fit_the_image_or_the_sheet() {
        let mut setup = PageSetup {
            a4: false,
            orientation: Orient::Auto,
            margin_mm: 0.0,
        };
        // A 300 dpi scan of an A4 sheet becomes an A4 page.
        let (page, _) = layout(2480, 3508, setup);
        assert!((page[0] - 595.0).abs() < 1.0 && (page[1] - 842.0).abs() < 1.0);
        assert_eq!(layout(64, 32, setup).0, [64.0, 32.0], "icons stay small");
        setup.a4 = true;
        setup.margin_mm = 10.0;
        let (page, at) = layout(1000, 500, setup);
        assert_eq!(page, [A4[1], A4[0]], "wide images get a wide page");
        assert!((at[0] - 28.35).abs() < 0.1, "{at:?}");
        assert!((at[0] * 2.0 + at[2] - page[0]).abs() < 0.1, "centred");
        setup.orientation = Orient::Portrait;
        assert_eq!(layout(1000, 500, setup).0, A4);
    }
}
