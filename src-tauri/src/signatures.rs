//! Saved signatures: transparent PNGs and an index in the app data folder (ADR-007).
//!
//! They only leave that folder when the user stamps one into a PDF.

use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use image::metadata::Orientation;
use image::{DynamicImage, ImageFormat, Rgba, RgbaImage};
use serde::{Deserialize, Serialize};

use crate::engine::error::EngineError;

const INDEX: &str = "index.json";
/// Longest side of a stored signature. At the usual size on a page this is far above 300 DPI.
const MAX_SIDE: u32 = 1200;

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Drawn,
    Typed,
    Imported,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Signature {
    pub id: String,
    pub name: String,
    pub kind: Kind,
    pub width_px: u32,
    pub height_px: u32,
    pub created_at: String,
}

/// A picture the user picked, ready to be saved as a signature.
#[derive(Debug, Serialize)]
pub struct Import {
    pub png: Vec<u8>,
    /// The file had no transparency of its own, so its background can be taken out.
    pub opaque: bool,
}

pub struct Library {
    dir: PathBuf,
    lock: Mutex<()>,
}

fn failed(e: impl std::fmt::Display) -> EngineError {
    EngineError::SignatureNotSaved(e.to_string())
}

impl Library {
    /// A folder that cannot be made is reported when the first signature is saved.
    pub fn new(dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&dir);
        Self {
            dir,
            lock: Mutex::default(),
        }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    /// Where a signature's picture is. Only real ids, so a path can never point elsewhere.
    pub fn path(&self, id: &str) -> Result<PathBuf, EngineError> {
        let id = uuid::Uuid::parse_str(id).map_err(|_| EngineError::SignatureMissing)?;
        Ok(self.dir.join(format!("{id}.png")))
    }

    pub fn read(&self, id: &str) -> Result<Vec<u8>, EngineError> {
        fs::read(self.path(id)?).map_err(|_| EngineError::SignatureMissing)
    }

    /// Newest first. Entries without a picture are left out, and pictures that the index does
    /// not know (it was damaged, or a save was cut short) are listed again.
    pub fn list(&self) -> Vec<Signature> {
        let _guard = self.lock.lock().unwrap_or_else(PoisonError::into_inner);
        self.entries()
    }

    fn entries(&self) -> Vec<Signature> {
        let mut list: Vec<Signature> = fs::read(self.dir.join(INDEX))
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        list.retain(|s| self.path(&s.id).is_ok_and(|p| p.is_file()));
        let lost = fs::read_dir(&self.dir)
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|entry| {
                let path = entry.path();
                let id = path.file_stem()?.to_str()?.to_owned();
                let png = path.extension().is_some_and(|e| e == "png");
                if !png || self.path(&id).ok()? != path || list.iter().any(|s| s.id == id) {
                    return None;
                }
                let (width_px, height_px) = image::image_dimensions(&path).ok()?;
                Some(Signature {
                    id,
                    name: "Signature".into(),
                    kind: Kind::Imported,
                    width_px,
                    height_px,
                    created_at: "1970-01-01T00:00:00.000Z".into(),
                })
            })
            .collect::<Vec<_>>();
        list.extend(lost);
        list
    }

    pub fn add(
        &self,
        name: &str,
        kind: Kind,
        created_at: String,
        png: &[u8],
    ) -> Result<Signature, EngineError> {
        let image = decode(png).ok_or_else(|| failed("the picture is damaged"))?;
        if ink_area(&image).is_none() {
            return Err(EngineError::NoInk);
        }
        let name = match name.trim() {
            "" => "Signature",
            name => name,
        };
        let signature = Signature {
            id: uuid::Uuid::new_v4().to_string(),
            name: name.chars().take(80).collect(),
            kind,
            width_px: image.width(),
            height_px: image.height(),
            created_at,
        };
        let _guard = self.lock.lock().unwrap_or_else(PoisonError::into_inner);
        fs::create_dir_all(&self.dir).map_err(failed)?;
        let mut list = self.entries();
        list.insert(0, signature.clone());
        // The picture first: one without an entry is found again, an entry without one is not.
        let path = self.path(&signature.id)?;
        self.write(&path, &encode(&image)?)?;
        if let Err(e) = self.write_index(&list) {
            let _ = fs::remove_file(path);
            return Err(e);
        }
        Ok(signature)
    }

    pub fn remove(&self, id: &str) -> Result<(), EngineError> {
        let path = self.path(id)?;
        let _guard = self.lock.lock().unwrap_or_else(PoisonError::into_inner);
        match fs::remove_file(path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                return Err(EngineError::SignatureNotRemoved(e.to_string()));
            }
            _ => {}
        }
        // `entries` already leaves out what has no picture.
        self.write_index(&self.entries())
    }

    fn write_index(&self, list: &[Signature]) -> Result<(), EngineError> {
        let json = serde_json::to_vec_pretty(list).map_err(failed)?;
        self.write(&self.dir.join(INDEX), &json)
    }

    /// Replaces a file in one step, so a crash never leaves half of one.
    fn write(&self, path: &Path, bytes: &[u8]) -> Result<(), EngineError> {
        let tmp = self.dir.join(format!(".{}.tmp", uuid::Uuid::new_v4()));
        fs::write(&tmp, bytes)
            .and_then(|()| fs::rename(&tmp, path))
            .map_err(|e| {
                let _ = fs::remove_file(&tmp);
                failed(e)
            })
    }
}

fn decode(png: &[u8]) -> Option<RgbaImage> {
    let image = image::load_from_memory_with_format(png, ImageFormat::Png).ok()?;
    Some(image.into_rgba8())
}

fn encode(image: &RgbaImage) -> Result<Vec<u8>, EngineError> {
    let mut bytes = Vec::new();
    image
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .map_err(failed)?;
    Ok(bytes)
}

/// The smallest box `[x, y, width, height]` around everything that can be seen.
fn ink_area(image: &RgbaImage) -> Option<[u32; 4]> {
    let (mut x0, mut y0, mut x1, mut y1) = (u32::MAX, u32::MAX, 0, 0);
    for (x, y, p) in image.enumerate_pixels() {
        if p[3] > 12 {
            (x0, y0) = (x0.min(x), y0.min(y));
            (x1, y1) = (x1.max(x), y1.max(y));
        }
    }
    (x0 <= x1).then(|| [x0, y0, x1 - x0 + 1, y1 - y0 + 1])
}

fn brightness(p: &Rgba<u8>) -> f32 {
    0.299 * f32::from(p[0]) + 0.587 * f32::from(p[1]) + 0.114 * f32::from(p[2])
}

/// Decodes a JPG upright. Phone photos are far larger than needed, so it is read at a smaller scale.
fn decode_jpeg(bytes: &[u8]) -> Option<RgbaImage> {
    let mut decoder = jpeg_decoder::Decoder::new(bytes);
    decoder
        .scale((MAX_SIDE * 2) as u16, (MAX_SIDE * 2) as u16)
        .ok()?;
    let pixels = decoder.decode().ok()?;
    let info = decoder.info()?;
    let (w, h) = (u32::from(info.width), u32::from(info.height));
    let mut image = match info.pixel_format {
        jpeg_decoder::PixelFormat::L8 => {
            DynamicImage::ImageLuma8(image::GrayImage::from_raw(w, h, pixels)?)
        }
        jpeg_decoder::PixelFormat::RGB24 => {
            DynamicImage::ImageRgb8(image::RgbImage::from_raw(w, h, pixels)?)
        }
        _ => return None,
    };
    if let Some(turn) = decoder.exif_data().and_then(Orientation::from_exif_chunk) {
        image.apply_orientation(turn);
    }
    Some(image.into_rgba8())
}

/// The colour of the paper in each part of the picture. Light falls off across a photo, and the
/// phone itself often throws a shadow, so one colour for the whole sheet is not enough.
struct Paper {
    cell: u32,
    columns: u32,
    rows: u32,
    colors: Vec<[f32; 3]>,
}

impl Paper {
    fn of(image: &RgbaImage) -> Self {
        let (w, h) = image.dimensions();
        // Much wider than a pen stroke, so that every part shows some paper.
        let cell = (w.max(h) / 40).max(24);
        let (columns, rows) = (w.div_ceil(cell), h.div_ceil(cell));
        let mut colors = Vec::with_capacity((columns * rows) as usize);
        for row in 0..rows {
            for column in 0..columns {
                let mut part: Vec<&Rgba<u8>> = (row * cell..((row + 1) * cell).min(h))
                    .flat_map(|y| {
                        (column * cell..((column + 1) * cell).min(w)).map(move |x| (x, y))
                    })
                    .map(|(x, y)| image.get_pixel(x, y))
                    .collect();
                part.sort_by(|a, b| brightness(a).total_cmp(&brightness(b)));
                // Ink is darker than paper. The very brightest pixels are noise.
                let light =
                    &part[part.len() * 7 / 10..(part.len() * 19 / 20).max(part.len() * 7 / 10 + 1)];
                colors.push([0, 1, 2].map(|c| {
                    light.iter().map(|p| f32::from(p[c])).sum::<f32>() / light.len() as f32
                }));
            }
        }
        let mut paper = Self {
            cell,
            columns,
            rows,
            colors,
        };
        paper.fill_ink();
        paper
    }

    fn level(color: [f32; 3]) -> f32 {
        0.299 * color[0] + 0.587 * color[1] + 0.114 * color[2]
    }

    /// A part that is all ink takes the paper of its neighbours. Shadows are never that dark.
    fn fill_ink(&mut self) {
        let before = self.colors.clone();
        for row in 0..self.rows {
            for column in 0..self.columns {
                let brightest = (row.saturating_sub(2)..(row + 3).min(self.rows))
                    .flat_map(|r| {
                        (column.saturating_sub(2)..(column + 3).min(self.columns))
                            .map(move |c| (r, c))
                    })
                    .map(|(r, c)| before[(r * self.columns + c) as usize])
                    .max_by(|a, b| Self::level(*a).total_cmp(&Self::level(*b)))
                    .unwrap_or([255.0; 3]);
                let own = &mut self.colors[(row * self.columns + column) as usize];
                if Self::level(*own) < Self::level(brightest) * 0.7 {
                    *own = brightest.map(|v| v * 0.7);
                }
            }
        }
    }

    /// Blends between the middles of the parts around this pixel.
    fn at(&self, x: u32, y: u32) -> [f32; 3] {
        let place = |v: u32, count: u32| {
            let v = ((v as f32 + 0.5) / self.cell as f32 - 0.5).clamp(0.0, (count - 1) as f32);
            (v as u32, (v as u32 + 1).min(count - 1), v.fract())
        };
        let (x0, x1, fx) = place(x, self.columns);
        let (y0, y1, fy) = place(y, self.rows);
        let color = |x: u32, y: u32| self.colors[(y * self.columns + x) as usize];
        let (a, b, c, d) = (color(x0, y0), color(x1, y0), color(x0, y1), color(x1, y1));
        [0, 1, 2].map(|i| {
            let top = a[i] + (b[i] - a[i]) * fx;
            let bottom = c[i] + (d[i] - c[i]) * fx;
            (top + (bottom - top) * fy).max(1.0)
        })
    }
}

/// Turns the paper of a scanned or photographed signature transparent. The edges of the strokes
/// become half transparent instead of keeping a light fringe.
fn clear_paper(image: &mut RgbaImage) {
    let paper = Paper::of(image);
    let mut levels: Vec<f32> = paper.colors.iter().map(|c| Paper::level(*c)).collect();
    levels.sort_by(f32::total_cmp);
    if levels[levels.len() / 2] < 80.0 {
        return; // Light ink on dark paper.
    }
    // First as if it lay on evenly lit, pure white paper.
    let mut white = image.clone();
    for (x, y, p) in white.enumerate_pixels_mut() {
        let own = paper.at(x, y);
        for c in 0..3 {
            p[c] = (f32::from(p[c]) / own[c] * 255.0).min(255.0) as u8;
        }
    }
    const LIGHT: f32 = 255.0 * 0.86;
    let mut dark: Vec<f32> = white
        .pixels()
        .map(brightness)
        .filter(|v| *v < LIGHT - 15.0)
        .collect();
    if dark.is_empty() {
        return; // Nothing written on it.
    }
    dark.sort_by(f32::total_cmp);
    // Most of a stroke is at least this dark.
    let full = dark[dark.len() / 3].min(LIGHT - 20.0);
    for p in white.pixels_mut() {
        let alpha = ((LIGHT - brightness(p)) / (LIGHT - full)).clamp(0.0, 1.0);
        if alpha > 0.0 {
            for c in 0..3 {
                let ink = (f32::from(p[c]) - (1.0 - alpha) * 255.0) / alpha;
                p[c] = ink.clamp(0.0, 255.0) as u8;
            }
        }
        p[3] = (alpha * 255.0).round() as u8;
    }
    remove_specks(&mut white);
    *image = white;
}

/// Dust and camera noise: marks smaller than the dot of an i, and faint smudges.
fn remove_specks(image: &mut RgbaImage) {
    let (w, h) = image.dimensions();
    let mut seen = vec![false; (w * h) as usize];
    let mut marks: Vec<(Vec<(u32, u32)>, u8)> = Vec::new();
    for start in (0..h).flat_map(|y| (0..w).map(move |x| (x, y))) {
        if seen[(start.1 * w + start.0) as usize] || image.get_pixel(start.0, start.1)[3] == 0 {
            continue;
        }
        seen[(start.1 * w + start.0) as usize] = true;
        let (mut mark, mut next, mut darkest) = (vec![start], 0, 0);
        while next < mark.len() {
            let (x, y) = mark[next];
            next += 1;
            darkest = darkest.max(image.get_pixel(x, y)[3]);
            for ny in y.saturating_sub(1)..(y + 2).min(h) {
                for nx in x.saturating_sub(1)..(x + 2).min(w) {
                    let at = (ny * w + nx) as usize;
                    if !seen[at] && image.get_pixel(nx, ny)[3] > 0 {
                        seen[at] = true;
                        mark.push((nx, ny));
                    }
                }
            }
        }
        marks.push((mark, darkest));
    }
    let Some((largest, _)) = marks.iter().max_by_key(|(m, _)| m.len()) else {
        return;
    };
    // A stroke has an edge on both sides, so its area says how wide the pen is.
    let is_edge = |&&(x, y): &&(u32, u32)| {
        [
            (x.wrapping_sub(1), y),
            (x + 1, y),
            (x, y.wrapping_sub(1)),
            (x, y + 1),
        ]
        .iter()
        .any(|&(x, y)| x >= w || y >= h || image.get_pixel(x, y)[3] == 0)
    };
    let edge = largest.iter().filter(is_edge).count().max(1);
    let pen = 2.0 * largest.len() as f32 / edge as f32;
    let dot = (pen * pen * 0.4).min(largest.len() as f32);
    for (mark, darkest) in marks {
        if (mark.len() as f32) < dot || darkest < 128 {
            for (x, y) in mark {
                image.get_pixel_mut(x, y)[3] = 0;
            }
        }
    }
}

/// Reads a PNG or JPG the user picked, cuts off its empty margin, and scales it down if it is large.
pub fn import(path: &Path, clear_background: bool) -> Result<Import, EngineError> {
    let name = || {
        path.file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default()
    };
    let bytes = fs::read(path).map_err(|e| match EngineError::from_file_io(e) {
        EngineError::Damaged => EngineError::NotAPicture(name()),
        e => e,
    })?;
    // By what is in the file: pictures often have the wrong ending.
    let picture = if bytes.starts_with(&[0xFF, 0xD8]) {
        decode_jpeg(&bytes)
    } else {
        decode(&bytes)
    };
    let mut image = picture.ok_or_else(|| EngineError::NotAPicture(name()))?;
    let opaque = image.pixels().all(|p| p[3] == 255);
    if image.width().max(image.height()) > MAX_SIDE * 2 {
        image = fit(image, MAX_SIDE * 2);
    }
    if opaque && clear_background {
        clear_paper(&mut image);
    }
    let [x, y, w, h] = ink_area(&image).ok_or(EngineError::NoInk)?;
    let image = image::imageops::crop_imm(&image, x, y, w, h).to_image();
    Ok(Import {
        png: encode(&fit(image, MAX_SIDE))?,
        opaque,
    })
}

/// Scales down to this longest side. Colours are weighted by opacity, so the invisible colour
/// of transparent pixels does not bleed into the strokes.
fn fit(image: RgbaImage, side: u32) -> RgbaImage {
    let (w, h) = image.dimensions();
    if w.max(h) <= side {
        return image;
    }
    let scale = side as f32 / w.max(h) as f32;
    let size = |v: u32| ((v as f32 * scale).round() as u32).max(1);
    let mut float = image::Rgba32FImage::from_fn(w, h, |x, y| {
        let p = image.get_pixel(x, y).0.map(|v| f32::from(v) / 255.0);
        Rgba([p[0] * p[3], p[1] * p[3], p[2] * p[3], p[3]])
    });
    float = image::imageops::resize(
        &float,
        size(w),
        size(h),
        image::imageops::FilterType::Triangle,
    );
    RgbaImage::from_fn(size(w), size(h), |x, y| {
        let p = float.get_pixel(x, y).0;
        let color = |v: f32| (v / p[3].max(1e-6) * 255.0).clamp(0.0, 255.0).round() as u8;
        Rgba([
            color(p[0]),
            color(p[1]),
            color(p[2]),
            (p[3] * 255.0).round() as u8,
        ])
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir() -> PathBuf {
        std::env::temp_dir().join(format!("mech-signatures-{}", uuid::Uuid::new_v4()))
    }

    /// A navy bar on a clear or white sheet.
    fn bar(paper: Rgba<u8>) -> RgbaImage {
        RgbaImage::from_fn(200, 100, |x, y| {
            if (40..160).contains(&x) && (45..55).contains(&y) {
                Rgba([26, 39, 68, 255])
            } else {
                paper
            }
        })
    }

    #[test]
    fn saves_lists_and_removes() {
        let dir = temp_dir();
        let library = Library::new(dir.clone());
        assert!(library.list().is_empty());
        let png = encode(&bar(Rgba([0, 0, 0, 0]))).unwrap();
        let add =
            |name: &str| library.add(name, Kind::Drawn, "2026-12-15T10:00:00.000Z".into(), &png);
        let first = add(" Test - full ").unwrap();
        let second = add("").unwrap();
        assert_eq!(first.name, "Test - full");
        assert_eq!((first.width_px, first.height_px), (200, 100));
        assert_eq!(
            library.list(),
            [second.clone(), first.clone()],
            "newest first"
        );
        assert_eq!(
            decode(&library.read(&first.id).unwrap()).unwrap(),
            bar(Rgba([0, 0, 0, 0]))
        );

        // A new start reads the same list, and a damaged index loses no picture.
        assert_eq!(Library::new(dir.clone()).list().len(), 2);
        fs::write(dir.join(INDEX), b"{ half a fi").unwrap();
        assert_eq!(library.list().len(), 2);

        library.remove(&first.id).unwrap();
        assert!(library.read(&first.id).is_err());
        assert_eq!(library.list().len(), 1);
        library.remove(&second.id).unwrap();
        assert_eq!(
            fs::read_dir(&dir).unwrap().count(),
            1,
            "only the index stays"
        );

        assert!(matches!(
            library.read("../settings"),
            Err(EngineError::SignatureMissing)
        ));
        let empty = encode(&RgbaImage::new(30, 30)).unwrap();
        assert!(matches!(
            library.add("x", Kind::Drawn, String::new(), &empty),
            Err(EngineError::NoInk)
        ));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn an_import_loses_its_paper_and_margin() {
        let dir = temp_dir();
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("scan.png");
        bar(Rgba([250, 248, 240, 255])).save(&file).unwrap();

        let cleared = import(&file, true).unwrap();
        assert!(cleared.opaque);
        let image = decode(&cleared.png).unwrap();
        assert_eq!(image.dimensions(), (120, 10), "cut to the ink");
        let p = image.get_pixel(60, 5);
        assert!(p[3] == 255 && p[2] > p[0], "still navy: {p:?}");

        let kept = decode(&import(&file, false).unwrap().png).unwrap();
        assert_eq!(kept.dimensions(), (200, 100));

        let file = dir.join("clear.png");
        bar(Rgba([0, 0, 0, 0])).save(&file).unwrap();
        assert!(!import(&file, true).unwrap().opaque);
        fs::write(&file, b"not a picture").unwrap();
        assert!(matches!(
            import(&file, true),
            Err(EngineError::NotAPicture(_))
        ));
        fs::remove_dir_all(dir).unwrap();
    }

    /// A phone photo: warm light that falls off, a soft shadow, noise and a speck of dust.
    #[test]
    fn a_photo_loses_its_paper_shadow_and_dust() {
        let (w, h) = (1600_u32, 1200_u32);
        let mut random = 7_u32;
        let mut pixels = Vec::new();
        for y in 0..h {
            for x in 0..w {
                random = random.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let noise = (random >> 24) as f32 / 255.0 * 12.0 - 6.0;
                let falloff = 1.0 - 0.35 * (x as f32 / w as f32);
                let shadow = 1.0 - 0.35 * ((y as f32 - 500.0) / 300.0).clamp(0.0, 1.0);
                let ink = (500..1100).contains(&x) && (600..616).contains(&y);
                let dust = (200..203).contains(&x) && (200..203).contains(&y);
                let color = if ink || dust {
                    [45.0, 60.0, 110.0]
                } else {
                    [235.0, 222.0, 196.0]
                };
                pixels.extend(
                    color.map(|v: f32| (v * falloff * shadow + noise).clamp(0.0, 255.0) as u8),
                );
            }
        }
        let mut jpeg = Vec::new();
        jpeg_encoder::Encoder::new(&mut jpeg, 80)
            .encode(&pixels, w as u16, h as u16, jpeg_encoder::ColorType::Rgb)
            .unwrap();
        let dir = temp_dir();
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("photo.jpg");
        fs::write(&file, &jpeg).unwrap();

        let result = import(&file, true).unwrap();
        assert!(result.opaque);
        let image = decode(&result.png).unwrap();
        assert!(
            image.width().abs_diff(600) < 8 && image.height().abs_diff(16) < 8,
            "cut to the ink: {:?}",
            image.dimensions()
        );
        for x in [20, 300, 580] {
            let p = image.get_pixel(x, image.height() / 2);
            assert!(p[3] > 230 && p[2] > p[0], "blue ink at {x}: {p:?}");
        }
        assert_eq!(
            decode(&import(&file, false).unwrap().png)
                .unwrap()
                .dimensions(),
            (1200, 900)
        );

        // Held sideways: the file says turn it a quarter clockwise.
        let exif = b"\xFF\xE1\0\x22Exif\0\0MM\0\x2A\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x06\0\0\0\0\0\0";
        let turned = [&jpeg[..2], exif, &jpeg[2..]].concat();
        fs::write(&file, turned).unwrap();
        let image = decode(&import(&file, true).unwrap().png).unwrap();
        assert!(
            image.height() > image.width() * 10,
            "{:?}",
            image.dimensions()
        );
        fs::write(&file, &jpeg[..300]).unwrap();
        assert!(matches!(
            import(&file, true),
            Err(EngineError::NotAPicture(_))
        ));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn large_pictures_shrink_without_dark_edges() {
        let white_ink = RgbaImage::from_fn(2400, 600, |x, _| {
            if x % 8 < 4 {
                Rgba([255, 255, 255, 255])
            } else {
                Rgba([0, 0, 0, 0])
            }
        });
        let small = fit(white_ink, MAX_SIDE);
        assert_eq!(small.dimensions(), (1200, 300));
        assert!(small.pixels().filter(|p| p[3] > 20).all(|p| p[0] > 250));
    }
}
