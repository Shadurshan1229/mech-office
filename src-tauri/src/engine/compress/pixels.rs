//! Decodes, scales and re-encodes single images. Works on the stored samples and keeps the
//! image's own colour space, so print colours (CMYK, spot, ICC) are never converted.

use std::collections::HashSet;
use std::io::Write;

use flate2::{Compression, write::ZlibEncoder};
use jpeg_decoder::{ColorTransform, Decoder};
use jpeg_encoder::{ColorType, Encoder, ImageBuffer, JpegColorType, SamplingFactor};
use lopdf::{Dictionary, Document, Object, Stream, dictionary};

use super::{array, deref, dict_of, field, number};

/// Larger images are left alone, to bound memory use.
pub const MAX_PIXELS: usize = 200_000_000;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Layout {
    Gray,
    Rgb,
    Cmyk,
    /// CMYK the way many print JPEGs store it.
    Ycck,
}

impl Layout {
    fn channels(self) -> usize {
        match self {
            Self::Gray => 1,
            Self::Rgb => 3,
            Self::Cmyk | Self::Ycck => 4,
        }
    }
}

#[derive(Clone, Debug)]
pub struct Pixels {
    pub width: usize,
    pub height: usize,
    pub layout: Layout,
    pub data: Vec<u8>,
    /// Came from a lossy format, so it has no perfectly sharp edges left to protect.
    pub lossy: bool,
}

/// Layout for colour spaces whose samples can be averaged and stored as JPEG.
fn layout_of(doc: &Document, space: &Object) -> Option<Layout> {
    match space {
        Object::Name(n) => match n.as_slice() {
            b"DeviceGray" | b"G" | b"CalGray" => Some(Layout::Gray),
            b"DeviceRGB" | b"RGB" | b"CalRGB" => Some(Layout::Rgb),
            b"DeviceCMYK" | b"CMYK" => Some(Layout::Cmyk),
            _ => None,
        },
        Object::Array(a) => match deref(doc, a.first()?).as_name().ok()? {
            b"ICCBased" => match number(field(doc, dict_of(doc, a.get(1)?)?, b"N"))? as i32 {
                1 => Some(Layout::Gray),
                3 => Some(Layout::Rgb),
                4 => Some(Layout::Cmyk),
                _ => None,
            },
            b"Separation" => Some(Layout::Gray),
            b"Indexed" | b"Lab" | b"DeviceN" | b"Pattern" => None,
            name => layout_of(doc, &Object::Name(name.to_vec())),
        },
        _ => None,
    }
}

/// Samples per pixel, for lossless work, where colours do not matter.
pub fn channels_of(doc: &Document, space: &Object) -> Option<usize> {
    if let Object::Array(a) = space
        && matches!(deref(doc, a.first()?).as_name(), Ok(b"Indexed" | b"I"))
    {
        return Some(1);
    }
    layout_of(doc, space).map(Layout::channels)
}

pub fn filters(doc: &Document, dict: &Dictionary) -> Vec<Vec<u8>> {
    let name = |o: &Object| o.as_name().map(<[u8]>::to_vec).unwrap_or_default();
    match field(doc, dict, b"Filter") {
        Object::Array(a) => a.iter().map(|f| name(deref(doc, f))).collect(),
        Object::Null => Vec::new(),
        f => vec![name(f)],
    }
}

/// A copy of the stream with direct filter entries and one parameter dictionary, the form
/// lopdf reads. `None` for combinations it would read wrongly.
pub fn simplified(doc: &Document, stream: &Stream) -> Option<Stream> {
    let filters = filters(doc, &stream.dict);
    let params = match field(doc, &stream.dict, b"DecodeParms") {
        Object::Array(a) => {
            let set: Vec<&Object> = a
                .iter()
                .map(|p| deref(doc, p))
                .filter(|p| !p.is_null())
                .collect();
            match set.as_slice() {
                [] => Object::Null,
                [one] if filters.len() == 1 => (*one).clone(),
                _ => return None,
            }
        }
        p => p.clone(),
    };
    let mut dict = Dictionary::new();
    if !filters.is_empty() {
        let names: Vec<Object> = filters.into_iter().map(Object::Name).collect();
        dict.set("Filter", names);
    }
    if let Object::Dictionary(p) = params {
        let mut direct = Dictionary::new();
        for (key, value) in p.iter() {
            direct.set(key.clone(), deref(doc, value).clone());
        }
        dict.set("DecodeParms", direct);
    }
    Some(Stream::new(dict, stream.content.clone()))
}

pub fn size(doc: &Document, dict: &Dictionary) -> Option<(usize, usize)> {
    let side = |key: &[u8]| {
        number(field(doc, dict, key))
            .filter(|n| *n >= 1.0)
            .map(|n| n as usize)
    };
    Some((side(b"Width")?, side(b"Height")?))
}

/// The JPEG or JPEG 2000 file inside an image stream, byte for byte as it was put there.
pub fn stored_file(doc: &Document, stream: &Stream) -> Option<Vec<u8>> {
    let names = filters(doc, &stream.dict);
    if names.len() == 1 {
        return Some(stream.content.clone());
    }
    let simple = simplified(doc, stream)?;
    if simple.dict.has(b"DecodeParms") {
        return None;
    }
    let outer: Vec<Object> = names[..names.len().checked_sub(1)?]
        .iter()
        .cloned()
        .map(Object::Name)
        .collect();
    Stream::new(dictionary! { "Filter" => outer }, simple.content)
        .decompressed_content_with_limit(MAX_PIXELS)
        .ok()
}

/// Reads an image's samples. `None` means "leave this image as it is".
pub fn decode(doc: &Document, stream: &Stream) -> Option<Pixels> {
    let dict = &stream.dict;
    let (width, height) = size(doc, dict)?;
    if width.checked_mul(height)? > MAX_PIXELS
        || matches!(field(doc, dict, b"ImageMask"), Object::Boolean(true))
    {
        return None;
    }
    let names = filters(doc, dict);
    let layout = layout_of(doc, field(doc, dict, b"ColorSpace"))?;
    if names
        .last()
        .is_some_and(|f| f == b"DCTDecode" || f == b"DCT")
    {
        if simplified(doc, stream)?.dict.has(b"DecodeParms") {
            return None; // a custom colour transform, or parameters of another filter
        }
        let pixels = decode_jpeg(&stored_file(doc, stream)?)?;
        let fits = pixels.layout.channels() == layout.channels()
            && (pixels.width, pixels.height) == (width, height);
        return fits.then_some(pixels);
    }

    let bits = number(field(doc, dict, b"BitsPerComponent"))? as usize;
    if !matches!(bits, 8 | 16) {
        return None;
    }
    let samples = width * height * layout.channels();
    let mut data = simplified(doc, stream)?
        .decompressed_content_with_limit(samples * 2 + height * 2 + 1024)
        .ok()?;
    if data.len() < samples * bits / 8 {
        return None;
    }
    if bits == 16 {
        data = data.as_chunks::<2>().0.iter().map(|s| s[0]).collect();
    }
    data.truncate(samples);
    Some(Pixels {
        width,
        height,
        layout,
        data,
        lossy: false,
    })
}

/// Colour layout from the JPEG's own headers. `None` for variants the decoder would get wrong.
fn jpeg_layout(bytes: &[u8]) -> Option<Layout> {
    let mut adobe = None;
    let mut i = 2;
    loop {
        while *bytes.get(i)? != 0xFF {
            i += 1;
        }
        while *bytes.get(i)? == 0xFF {
            i += 1;
        }
        let marker = bytes[i];
        if matches!(marker, 0x00 | 0x01 | 0xD0..=0xD8) {
            i += 1;
            continue;
        }
        let length = usize::from(u16::from_be_bytes([*bytes.get(i + 1)?, *bytes.get(i + 2)?]));
        let body = bytes.get(i + 3..(i + 1 + length).max(i + 3))?;
        match marker {
            0xEE if body.starts_with(b"Adobe") => adobe = body.get(11).copied(),
            0xC0..=0xC2 => {
                if *body.first()? != 8 {
                    return None;
                }
                let ids: Vec<u8> = body.get(6..)?.chunks(3).map(|c| c[0]).collect();
                return match (*body.get(5)?, adobe) {
                    (1, _) => Some(Layout::Gray),
                    (3, Some(0)) => None, // stored as RGB
                    (3, None) if ids == *b"RGB" => None,
                    (3, _) => Some(Layout::Rgb),
                    (4, Some(2)) => Some(Layout::Ycck),
                    (4, _) => Some(Layout::Cmyk),
                    _ => None,
                };
            }
            // Arithmetic, lossless and hierarchical JPEG, or data before any size.
            0xC3 | 0xC5..=0xC7 | 0xC9..=0xCB | 0xCD..=0xCF | 0xDA => return None,
            _ => {}
        }
        i += 1 + length;
    }
}

fn decode_jpeg(bytes: &[u8]) -> Option<Pixels> {
    let layout = jpeg_layout(bytes)?;
    let mut decoder = Decoder::new(bytes);
    decoder.set_max_decoding_buffer_size(MAX_PIXELS * 4);
    decoder.set_color_transform(match layout {
        Layout::Gray => ColorTransform::Grayscale,
        Layout::Rgb => ColorTransform::YCbCr,
        // Also for YCCK: this only inverts the samples, which is undone below.
        Layout::Cmyk | Layout::Ycck => ColorTransform::CMYK,
    });
    let mut data = decoder.decode().ok()?;
    let info = decoder.info()?;
    let (width, height) = (usize::from(info.width), usize::from(info.height));
    if data.len() != width * height * layout.channels() {
        return None;
    }
    if layout.channels() == 4 {
        data.iter_mut().for_each(|v| *v = 255 - *v);
    }
    Some(Pixels {
        width,
        height,
        layout,
        data,
        lossy: true,
    })
}

impl Pixels {
    pub fn from_rgb(image: image::RgbImage) -> Self {
        let gray = image.pixels().all(|p| p[0] == p[1] && p[1] == p[2]);
        let pixels = Self {
            width: image.width() as usize,
            height: image.height() as usize,
            layout: Layout::Rgb,
            data: image.into_raw(),
            lossy: true,
        };
        if gray { pixels.into_gray() } else { pixels }
    }

    pub fn channels(&self) -> usize {
        self.layout.channels()
    }

    pub fn into_gray(mut self) -> Self {
        if self.layout == Layout::Rgb {
            let luma = |&[r, g, b]: &[u8; 3]| {
                ((u32::from(r) * 77 + u32::from(g) * 150 + u32::from(b) * 29) >> 8) as u8
            };
            self.data = self.data.as_chunks::<3>().0.iter().map(luma).collect();
            self.layout = Layout::Gray;
        }
        self
    }

    /// Screenshots, charts and line art: few colours, sharp edges. JPEG would blur them, and
    /// lossless compression already makes them small.
    pub fn is_flat(&self) -> bool {
        if self.lossy {
            return false;
        }
        let limit = if self.layout == Layout::Gray { 16 } else { 256 };
        let mut seen = HashSet::new();
        self.data
            .chunks_exact(self.channels())
            .all(|p| seen.contains(p) || (seen.len() < limit && seen.insert(p)))
    }

    /// Scales down by averaging the area each new pixel covers.
    pub fn shrink(&self, width: usize, height: usize) -> Self {
        let n = self.channels();
        // Across first, then down. Weights are 16-bit fractions that add up to exactly 1.
        let columns = spans(self.width, width);
        let stride = width * n;
        let mut rows = vec![0u8; stride * self.height];
        let lines = self.data.chunks_exact(self.width * n);
        for (line, out) in lines.zip(rows.chunks_exact_mut(stride)) {
            for ((first, weights), out) in columns.iter().zip(out.chunks_exact_mut(n)) {
                for (c, out) in out.iter_mut().enumerate() {
                    let sum: u32 = weights
                        .iter()
                        .enumerate()
                        .map(|(i, w)| u32::from(line[(first + i) * n + c]) * w)
                        .sum();
                    *out = ((sum + 0x8000) >> 16) as u8;
                }
            }
        }
        let mut data = Vec::with_capacity(stride * height);
        let mut sums = vec![0u32; stride];
        for (first, weights) in spans(self.height, height) {
            sums.fill(0x8000);
            for (i, w) in weights.iter().enumerate() {
                let line = &rows[(first + i) * stride..][..stride];
                for (sum, v) in sums.iter_mut().zip(line) {
                    *sum += u32::from(*v) * w;
                }
            }
            data.extend(sums.iter().map(|s| (s >> 16) as u8));
        }
        Self {
            width,
            height,
            data,
            ..*self
        }
    }

    pub fn to_jpeg(&self, quality: u8) -> Option<Vec<u8>> {
        let width = u16::try_from(self.width).ok()?;
        let height = u16::try_from(self.height).ok()?;
        let mut out = Vec::new();
        // Optimised Huffman tables would save a few percent more, but this encoder then puts each
        // colour in a scan of its own, which some decoders get wrong.
        let mut encoder = Encoder::new(&mut out, quality);
        if self.layout == Layout::Rgb {
            // Images that never were a JPEG may have thin coloured lines: keep full colour detail.
            encoder.set_sampling_factor(if self.lossy || quality < 70 {
                SamplingFactor::R_4_2_0
            } else {
                SamplingFactor::R_4_4_4
            });
        }
        match self.layout {
            Layout::Gray => encoder.encode(&self.data, width, height, ColorType::Luma),
            Layout::Rgb => encoder.encode(&self.data, width, height, ColorType::Rgb),
            Layout::Cmyk | Layout::Ycck => encoder.encode_image(FourChannels {
                pixels: self,
                width,
                height,
            }),
        }
        .ok()?;
        Some(out)
    }
}

/// Which source pixels make up each of `to` pixels, and how much each one counts.
fn spans(from: usize, to: usize) -> Vec<(usize, Vec<u32>)> {
    let ratio = from as f64 / to as f64;
    (0..to)
        .map(|i| {
            let start = i as f64 * ratio;
            let end = ((i + 1) as f64 * ratio).min(from as f64);
            let first = start as usize;
            let last = (end.ceil() as usize).clamp(first + 1, from);
            let mut weights: Vec<u32> = (first..last)
                .map(|p| {
                    let covered = (end.min(p as f64 + 1.0) - start.max(p as f64)).max(0.0);
                    (covered / (end - start) * 65_535.0) as u32
                })
                .collect();
            // Rounding leftovers go to the middle, so flat colours stay exactly the same.
            let middle = weights.len() / 2;
            weights[middle] += 65_536 - weights.iter().sum::<u32>();
            (first, weights)
        })
        .collect()
}

/// Passes four-channel samples through untouched. The encoder's own CMYK input inverts them.
struct FourChannels<'a> {
    pixels: &'a Pixels,
    width: u16,
    height: u16,
}

impl ImageBuffer for FourChannels<'_> {
    fn get_jpeg_color_type(&self) -> JpegColorType {
        match self.pixels.layout {
            Layout::Ycck => JpegColorType::Ycck,
            _ => JpegColorType::Cmyk,
        }
    }

    fn width(&self) -> u16 {
        self.width
    }

    fn height(&self) -> u16 {
        self.height
    }

    fn fill_buffers(&self, y: u16, buffers: &mut [Vec<u8>; 4]) {
        let stride = self.pixels.width * 4;
        let row = &self.pixels.data[usize::from(y) * stride..][..stride];
        for pixel in row.as_chunks::<4>().0 {
            for (buffer, v) in buffers.iter_mut().zip(pixel) {
                buffer.push(*v);
            }
        }
    }
}

pub fn deflate(data: &[u8]) -> Vec<u8> {
    let mut encoder = ZlibEncoder::new(Vec::with_capacity(data.len() / 2), Compression::best());
    // Writing to memory does not fail.
    let _ = encoder.write_all(data);
    encoder.finish().unwrap_or_default()
}

/// Lossless image data: plain, or with PNG row filters when that is smaller. Returns the data
/// and the `DecodeParms` it needs.
pub fn deflate_image(
    data: &[u8],
    width: usize,
    channels: usize,
    bits: usize,
) -> (Vec<u8>, Option<Dictionary>) {
    let plain = deflate(data);
    let stride = width * channels * bits / 8;
    if bits < 8 || stride == 0 || !data.len().is_multiple_of(stride) {
        return (plain, None);
    }
    let filtered = deflate(&png_filter(data, stride, channels * bits / 8));
    if filtered.len() >= plain.len() {
        return (plain, None);
    }
    let params = dictionary! {
        "Predictor" => 15,
        "Colors" => channels as i64,
        "BitsPerComponent" => bits as i64,
        "Columns" => width as i64,
    };
    (filtered, Some(params))
}

/// Picks the PNG filter with the smallest differences for each row, the usual heuristic.
pub fn png_filter(data: &[u8], stride: usize, step: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len() + data.len() / stride);
    let zero = vec![0u8; stride];
    let mut above: &[u8] = &zero;
    let mut tries: [Vec<u8>; 5] = std::array::from_fn(|_| vec![0; stride]);
    for row in data.chunks_exact(stride) {
        for i in 0..stride {
            let (a, c) = if i >= step {
                (row[i - step], above[i - step])
            } else {
                (0, 0)
            };
            let (x, b) = (row[i], above[i]);
            tries[0][i] = x;
            tries[1][i] = x.wrapping_sub(a);
            tries[2][i] = x.wrapping_sub(b);
            tries[3][i] = x.wrapping_sub(u16::midpoint(u16::from(a), u16::from(b)) as u8);
            tries[4][i] = x.wrapping_sub(paeth(a, b, c));
        }
        let cost = |i: &usize| {
            let differences = tries[*i].iter();
            differences
                .map(|v| u64::from(v.cast_signed().unsigned_abs()))
                .sum::<u64>()
        };
        let best = (0..5).min_by_key(cost).unwrap_or(0);
        out.push(best as u8);
        out.extend_from_slice(&tries[best]);
        above = row;
    }
    out
}

fn paeth(a: u8, b: u8, c: u8) -> u8 {
    let p = i16::from(a) + i16::from(b) - i16::from(c);
    let d = |v: u8| (p - i16::from(v)).abs();
    if d(a) <= d(b) && d(a) <= d(c) {
        a
    } else if d(b) <= d(c) {
        b
    } else {
        c
    }
}

/// Whether the image uses a feature that lossy re-encoding would break.
pub fn is_delicate(doc: &Document, dict: &Dictionary) -> bool {
    // A colour key mask makes exact sample values transparent.
    matches!(field(doc, dict, b"Mask"), Object::Array(_))
        || number(field(doc, dict, b"SMaskInData")).is_some_and(|n| n != 0.0)
        // Already blended with its mask: both must keep the same size.
        || dict_of(doc, field(doc, dict, b"SMask")).is_some_and(|m| m.has(b"Matte"))
        || !array(doc, dict, b"Alternates").is_empty()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn photo(layout: Layout) -> Pixels {
        let n = layout.channels();
        let (width, height) = (160, 120);
        let sample = |i: usize| {
            let (x, y, c) = (i / n % width, i / n / width, i % n);
            let wave = (x as f64 * (c + 1) as f64 / 30.0).sin() * (y as f64 / 25.0).cos();
            (128.0 + 100.0 * wave) as u8
        };
        Pixels {
            width,
            height,
            layout,
            data: (0..width * height * n).map(sample).collect(),
            lossy: false,
        }
    }

    fn flat(width: usize, height: usize, layout: Layout, value: u8) -> Pixels {
        Pixels {
            width,
            height,
            layout,
            data: vec![value; width * height * layout.channels()],
            lossy: false,
        }
    }

    #[test]
    fn every_layout_survives_a_jpeg_round_trip() {
        for layout in [Layout::Gray, Layout::Rgb, Layout::Cmyk, Layout::Ycck] {
            let original = photo(layout);
            let back = decode_jpeg(&original.to_jpeg(90).unwrap()).unwrap();
            assert_eq!(back.layout, layout);
            assert_eq!(back.data.len(), original.data.len());
            let pairs = back.data.iter().zip(&original.data);
            let total: f64 = pairs.map(|(a, b)| f64::from(a.abs_diff(*b))).sum();
            let error = total / original.data.len() as f64;
            assert!(error < 3.0, "{layout:?}: {error}");
        }
    }

    /// Other programs may store each colour in a scan of its own, at half the detail.
    #[test]
    fn reads_reduced_colour_detail_in_one_scan_or_several() {
        let mut p = photo(Layout::Rgb).shrink(149, 113);
        p.lossy = true;
        for several in [false, true] {
            let mut jpeg = Vec::new();
            let mut encoder = Encoder::new(&mut jpeg, 80);
            encoder.set_sampling_factor(SamplingFactor::R_4_2_0);
            encoder.set_optimized_huffman_tables(several);
            encoder.encode(&p.data, 149, 113, ColorType::Rgb).unwrap();
            let back = decode_jpeg(&jpeg).unwrap();
            let pairs = back.data.iter().zip(&p.data);
            let total: f64 = pairs.map(|(a, b)| f64::from(a.abs_diff(*b))).sum();
            let error = total / p.data.len() as f64;
            assert!(error < 4.0, "several scans: {several}, error {error}");
        }
    }

    #[test]
    fn shrinking_keeps_flat_areas_exact_and_averages_the_rest() {
        let white = flat(100, 70, Layout::Rgb, 255).shrink(37, 23);
        assert_eq!(white.data.len(), 37 * 23 * 3);
        assert!(white.data.iter().all(|v| *v == 255));
        let mut stripes = flat(64, 64, Layout::Gray, 0);
        stripes.data.iter_mut().step_by(2).for_each(|v| *v = 200);
        assert!(stripes.shrink(32, 32).data.iter().all(|v| *v == 100));
    }

    #[test]
    fn lossless_image_data_reads_back_the_same() {
        let p = photo(Layout::Rgb);
        let (data, params) = deflate_image(&p.data, p.width, 3, 8);
        let params = params.expect("row filters help on a smooth image");
        let dict = dictionary! { "Filter" => "FlateDecode", "DecodeParms" => params };
        let back = Stream::new(dict, data).decompressed_content().unwrap();
        assert_eq!(back, p.data);
        assert!(!p.is_flat());
        assert!(flat(10, 10, Layout::Rgb, 7).is_flat());
    }
}
