//! Makes a PDF smaller: lossless cleanup of everything, plus scaling and re-encoding of images.
//!
//! Unlike merge and split, this edits a copy of the whole document, so accessibility tags,
//! page labels, forms and attachments stay. Only signature values go: a signature cannot stay
//! valid once the file changes.

pub(super) mod pixels;
pub(super) mod usage;

use std::collections::{HashMap, HashSet};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::sync::OnceLock;

use lopdf::{Dictionary, Document, Object, ObjectId, Stream, dictionary};
use rayon::prelude::*;
use serde::Deserialize;

use super::error::EngineError;
use super::structure::{self, NULL, PlanOptions, PlannedPage, Source};
use pixels::{Layout, Pixels};
use usage::{Drawn, is};

/// Images that are only a little sharper than asked for are not scaled: it would blur them
/// and save almost nothing.
const RESOLUTION_SLACK: f32 = 1.25;
/// A lossy version must be clearly smaller, or the original image stays.
const WORTH_IT: f32 = 0.9;
/// Images below this many bytes are not worth touching.
const TINY: usize = 2_000;
/// How many images an estimate really compresses. The rest are assumed to shrink alike.
const SAMPLE: usize = 12;
const MAX_STREAM: usize = 512 * 1024 * 1024;

/// What to do, as sent by the UI. The presets live there.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub struct CompressOptions {
    /// Scale images down to this many pixels per inch. `None` keeps their resolution.
    pub dpi: Option<u16>,
    /// JPEG quality, 1 to 100. `None` is lossless: images keep every pixel.
    pub quality: Option<u8>,
    pub strip_metadata: bool,
    pub remove_unused: bool,
    pub grayscale: bool,
}

/// Draws a one-page PDF at one pixel per point. Used to decode formats only PDFium reads.
pub type Draw<'a> = &'a (dyn Fn(Vec<u8>) -> Option<image::RgbImage> + Sync);

type Progress<'a> = &'a dyn Fn(f32) -> Result<(), EngineError>;

/// A document read once and compressed in as many ways as the user tries.
pub struct Prepared {
    source: Source,
    images: Vec<ImageUse>,
    /// Images as the user would count them, without masks.
    pub image_count: usize,
    /// Losslessly recompressed streams that came out smaller. The same for every preset.
    cleaned: OnceLock<HashMap<ObjectId, Stream>>,
}

#[derive(Clone, Copy)]
struct ImageUse {
    id: ObjectId,
    bytes: usize,
    /// `None` if it is used somewhere that could not be measured.
    drawn: Option<Drawn>,
    is_mask: bool,
}

impl Prepared {
    pub fn new(source: Source) -> Self {
        let doc = source.doc();
        let usage = usage::measure(doc, source.page_dicts());
        let is_image = |id: &ObjectId| matches!(doc.objects.get(id), Some(Object::Stream(s)) if is(doc, s, b"Image"));

        // A mask is drawn at the size of the image it belongs to.
        let mut mask_of: HashMap<ObjectId, Vec<ObjectId>> = HashMap::new();
        for (id, object) in &doc.objects {
            if let Object::Stream(s) = object
                && is_image(id)
                && let Ok(Object::Reference(mask)) = s.dict.get(b"SMask")
            {
                mask_of.entry(*mask).or_default().push(*id);
            }
        }
        let drawn = |id: &ObjectId| {
            (!usage.unknown.contains(id))
                .then(|| usage.drawn.get(id).copied())
                .flatten()
        };
        let mut images: Vec<ImageUse> = doc
            .objects
            .iter()
            .filter(|(id, _)| is_image(id))
            .filter_map(|(id, object)| {
                let Object::Stream(s) = object else {
                    return None;
                };
                let owners = mask_of.get(id);
                let drawn = match owners {
                    None => drawn(id),
                    Some(owners) => owners
                        .iter()
                        .chain(usage.drawn.contains_key(id).then_some(id))
                        .map(&drawn)
                        .reduce(|a, b| {
                            let (a, b) = (a?, b?);
                            Some(Drawn {
                                width: a.width.max(b.width),
                                height: a.height.max(b.height),
                            })
                        })
                        .flatten(),
                };
                Some(ImageUse {
                    id: *id,
                    bytes: s.content.len(),
                    drawn,
                    is_mask: owners.is_some(),
                })
            })
            .collect();
        // Largest first: they take longest, and estimates sample from the top.
        images.sort_by_key(|i| std::cmp::Reverse(i.bytes));
        Self {
            image_count: images.iter().filter(|i| !i.is_mask).count(),
            images,
            cleaned: OnceLock::new(),
            source,
        }
    }

    /// The whole document, compressed.
    pub fn compress(
        &self,
        options: CompressOptions,
        draw: Draw,
        progress: Progress,
    ) -> Result<Document, EngineError> {
        let all: Vec<ImageUse> = self.images.clone();
        let replaced = self.replace_images(&all, options, draw, &|done| progress(0.8 * done))?;
        progress(0.8)?;
        Ok(self.assemble(replaced, options))
    }

    /// About how many bytes `compress` will produce.
    pub fn estimate(&self, options: CompressOptions, draw: Draw) -> Result<u64, EngineError> {
        // Every n-th image by size, so small and large ones are both represented.
        let step = self.images.len().div_ceil(SAMPLE).max(1);
        let (sample, rest): (Vec<_>, Vec<_>) = self
            .images
            .iter()
            .enumerate()
            .partition(|(i, _)| i % step == 0);
        let images = |list: Vec<(usize, &ImageUse)>| list.into_iter().map(|(_, i)| *i).collect();
        let (sample, rest): (Vec<ImageUse>, Vec<ImageUse>) = (images(sample), images(rest));
        let replaced = self.replace_images(&sample, options, draw, &|_| Ok(()))?;

        let cleaned = self.cleaned();
        let size = |i: &ImageUse| {
            let stream = replaced.get(&i.id).or_else(|| cleaned.get(&i.id));
            stream.map_or(i.bytes, |s| s.content.len()) as f64
        };
        let bytes = |list: &[ImageUse]| list.iter().map(|i| i.bytes as f64).sum::<f64>();
        // The rest are in the file below at their lossless size. Swap that for a guess, unless
        // lossless is what was asked for.
        let correction = if options.quality.is_some() && !rest.is_empty() {
            let ratio = sample.iter().map(size).sum::<f64>() / bytes(&sample).max(1.0);
            bytes(&rest) * ratio - rest.iter().map(size).sum::<f64>()
        } else {
            0.0
        };
        let mut counter = Counter(0);
        structure::save(&mut self.assemble(replaced, options), &mut counter)?;
        Ok((counter.0 as f64 + correction).max(0.0) as u64)
    }

    fn cleaned(&self) -> &HashMap<ObjectId, Stream> {
        self.cleaned
            .get_or_init(|| clean_streams(self.source.doc()))
    }

    /// One page with its images compressed, as a document of its own.
    pub fn page(
        &self,
        index: u32,
        options: CompressOptions,
        draw: Draw,
    ) -> Result<Vec<u8>, EngineError> {
        let page = PlannedPage {
            source: 0,
            index,
            rotation: 0,
        };
        let one = structure::build(
            std::slice::from_ref(&self.source),
            &[page],
            PlanOptions::default(),
            |_| Ok(()),
        )?;
        let one = Self::new(Source::new(String::new(), one)?);
        let replaced = one.replace_images(&one.images, options, draw, &|_| Ok(()))?;
        let mut doc = one.source.into_doc();
        for (id, stream) in replaced {
            doc.objects.insert(id, Object::Stream(stream));
        }
        if options.grayscale {
            add_gray_layer(&mut doc);
        }
        let mut bytes = Vec::new();
        structure::save(&mut doc, &mut bytes)?;
        Ok(bytes)
    }

    fn replace_images(
        &self,
        images: &[ImageUse],
        options: CompressOptions,
        draw: Draw,
        progress: Progress,
    ) -> Result<HashMap<ObjectId, Stream>, EngineError> {
        let mut replaced = HashMap::new();
        let Some(quality) = options.quality else {
            return Ok(replaced);
        };
        let total: usize = images.iter().map(|i| i.bytes).sum::<usize>().max(1);
        let mut done = 0;
        // In small batches: decoded images are big, and the user can cancel in between.
        for batch in images.chunks(rayon::current_num_threads().clamp(2, 8)) {
            progress(done as f32 / total as f32)?;
            let results: Vec<_> = batch
                .par_iter()
                .filter_map(|image| {
                    let stream = self.shrink_image(*image, options, quality, draw)?;
                    Some((image.id, stream))
                })
                .collect();
            replaced.extend(results);
            done += batch.iter().map(|i| i.bytes).sum::<usize>();
        }
        Ok(replaced)
    }

    /// The lossy version of one image, or `None` to keep it as it is.
    fn shrink_image(
        &self,
        image: ImageUse,
        options: CompressOptions,
        quality: u8,
        draw: Draw,
    ) -> Option<Stream> {
        let doc = self.source.doc();
        let Object::Stream(stream) = doc.objects.get(&image.id)? else {
            return None;
        };
        if image.bytes < TINY || pixels::is_delicate(doc, &stream.dict) {
            return None;
        }
        let (width, height) = pixels::size(doc, &stream.dict)?;
        let (to_width, to_height) = options
            .dpi
            .and_then(|dpi| target_size(width, height, image.drawn?, f32::from(dpi)))
            .unwrap_or((width, height));

        let jpx = pixels::filters(doc, &stream.dict) == [b"JPXDecode"];
        let (pixels, dict) = if jpx {
            if image.is_mask || (to_width, to_height) == (width, height) {
                return None; // already well compressed, so only scaling helps
            }
            let drawn = draw(single_image(doc, image.id, to_width, to_height)?)?;
            if (drawn.width() as usize, drawn.height() as usize) != (to_width, to_height) {
                return None;
            }
            let pixels = Pixels::from_rgb(drawn);
            let mut dict = stream.dict.clone();
            dict.remove(b"Decode");
            dict.remove(b"SMaskInData");
            dict.set("ColorSpace", device_space(pixels.layout));
            (pixels, dict)
        } else {
            let mut pixels = pixels::decode(doc, stream)?;
            if pixels.is_flat() {
                return None;
            }
            if (to_width, to_height) != (width, height) {
                pixels = pixels.shrink(to_width, to_height);
            }
            let mut dict = stream.dict.clone();
            if options.grayscale && pixels.layout == Layout::Rgb && !dict.has(b"Decode") {
                pixels = pixels.into_gray();
                dict.set("ColorSpace", device_space(Layout::Gray));
            }
            (pixels, dict)
        };

        let mut dict = dict;
        dict.remove(b"DecodeParms");
        dict.set("Width", to_width as i64);
        dict.set("Height", to_height as i64);
        dict.set("BitsPerComponent", 8);
        let content = if image.is_mask {
            // JPEG noise in a mask would show as a halo.
            let (data, params) =
                pixels::deflate_image(&pixels.data, pixels.width, pixels.channels(), 8);
            dict.set("Filter", "FlateDecode");
            if let Some(params) = params {
                dict.set("DecodeParms", params);
            }
            data
        } else {
            dict.set("Filter", "DCTDecode");
            pixels.to_jpeg(quality)?
        };
        ((content.len() as f32) < image.bytes as f32 * WORTH_IT)
            .then(|| Stream::new(dict, content).with_compression(false))
    }

    /// A copy of the document with the new images and all lossless savings.
    fn assemble(&self, replaced: HashMap<ObjectId, Stream>, options: CompressOptions) -> Document {
        let cleaned = self.cleaned();
        let mut doc = self.source.doc().clone();
        for (id, stream) in cleaned {
            if !replaced.contains_key(id) {
                doc.objects.insert(*id, Object::Stream(stream.clone()));
            }
        }
        for (id, stream) in replaced {
            doc.objects.insert(id, Object::Stream(stream));
        }

        ready_to_change(&mut doc);
        if options.strip_metadata {
            strip_metadata(&mut doc);
        }
        if options.grayscale {
            add_gray_layer(&mut doc);
        }
        if options.remove_unused {
            for object in doc.objects.values_mut() {
                if let Object::Dictionary(d) = object
                    && d.has_type(b"Page")
                {
                    d.remove(b"Thumb");
                }
            }
            share_duplicates(&mut doc);
            doc.prune_objects();
        }
        doc
    }
}

/// A one-page PDF that shows only this image, without its mask.
pub(super) fn single_image(
    source: &Document,
    id: ObjectId,
    width: usize,
    height: usize,
) -> Option<Vec<u8>> {
    let Object::Stream(stream) = source.objects.get(&id)? else {
        return None;
    };
    let mut image = stream.clone();
    for key in ["SMask", "Mask", "Metadata", "OC", "StructParent"] {
        image.dict.remove(key.as_bytes());
    }
    let space = resolved(source, image.dict.get(b"ColorSpace").unwrap_or(&NULL), 0)?;
    if !space.is_null() {
        image.dict.set("ColorSpace", space);
    }
    let mut doc = Document::new();
    // A colour profile is a stream, and streams cannot be stored inside other objects.
    let mut spaces = image
        .dict
        .get(b"ColorSpace")
        .cloned()
        .unwrap_or(Object::Null);
    if let Object::Array(a) = &mut spaces {
        for item in a.iter_mut() {
            if matches!(item, Object::Stream(_)) {
                let stream = std::mem::replace(item, Object::Null);
                *item = Object::Reference(doc.add_object(stream));
            }
        }
        image.dict.set("ColorSpace", spaces);
    }
    let image = doc.add_object(Object::Stream(image));
    let content = format!("{width} 0 0 {height} 0 0 cm /I Do").into_bytes();
    let content = doc.add_object(Stream::new(Dictionary::new(), content));
    let pages = doc.new_object_id();
    let page = doc.add_object(dictionary! {
        "Type" => "Page",
        "Parent" => pages,
        "MediaBox" => vec![0.into(), 0.into(), (width as i64).into(), (height as i64).into()],
        "Resources" => dictionary! { "XObject" => dictionary! { "I" => image } },
        "Contents" => content,
    });
    let tree = dictionary! { "Type" => "Pages", "Count" => 1, "Kids" => vec![page.into()] };
    doc.objects.insert(pages, Object::Dictionary(tree));
    let root = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages });
    doc.trailer.set("Root", root);
    let mut bytes = Vec::new();
    structure::save(&mut doc, &mut bytes).ok()?;
    Some(bytes)
}

struct Counter(u64);

impl std::io::Write for Counter {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0 += bytes.len() as u64;
        Ok(bytes.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// New pixel size, or `None` if the image is not clearly sharper than `dpi`.
fn target_size(width: usize, height: usize, drawn: Drawn, dpi: f32) -> Option<(usize, usize)> {
    let across = width as f32 * 72.0 / drawn.width;
    let down = height as f32 * 72.0 / drawn.height;
    let current = across.min(down);
    if !current.is_finite() || current <= dpi * RESOLUTION_SLACK {
        return None;
    }
    let scaled = |side: usize| ((side as f32 * dpi / current).round() as usize).clamp(1, side);
    Some((scaled(width), scaled(height)))
}

fn device_space(layout: Layout) -> &'static str {
    match layout {
        Layout::Gray => "DeviceGray",
        Layout::Rgb => "DeviceRGB",
        Layout::Cmyk | Layout::Ycck => "DeviceCMYK",
    }
}

/// Follows references inside a colour space, so it can move to another document.
fn resolved(doc: &Document, object: &Object, depth: usize) -> Option<Object> {
    if depth > 4 {
        return None;
    }
    Some(match deref(doc, object) {
        Object::Array(a) => Object::Array(
            a.iter()
                .map(|o| resolved(doc, o, depth + 1))
                .collect::<Option<_>>()?,
        ),
        Object::Stream(s) => {
            let mut s = s.clone();
            s.dict.remove(b"Alternate");
            s.dict.remove(b"Metadata");
            Object::Stream(s)
        }
        other => other.clone(),
    })
}

/// Recompresses every stream without changing its content. Returns those that got smaller.
fn clean_streams(doc: &Document) -> HashMap<ObjectId, Stream> {
    const LOSSLESS: [&[u8]; 9] = [
        b"FlateDecode",
        b"Fl",
        b"LZWDecode",
        b"LZW",
        b"ASCII85Decode",
        b"A85",
        b"ASCIIHexDecode",
        b"AHx",
        b"RunLengthDecode",
    ];
    doc.objects
        .par_iter()
        .filter_map(|(id, object)| {
            let Object::Stream(s) = object else {
                return None;
            };
            let filters = pixels::filters(doc, &s.dict);
            let skip = s.content.len() < 64
                || s.dict.has(b"F")
                || s.dict.has_type(b"Metadata")
                || s.dict.has_type(b"XRef")
                || s.dict.has_type(b"ObjStm")
                || !filters.iter().all(|f| LOSSLESS.contains(&f.as_slice()));
            if skip {
                return None;
            }
            let plain = pixels::simplified(doc, s)?
                .decompressed_content_with_limit(MAX_STREAM)
                .ok()?;
            if plain.is_empty() {
                return None;
            }
            let (content, params) = match image_row(doc, s) {
                Some((width, channels, bits)) => {
                    pixels::deflate_image(&plain, width, channels, bits)
                }
                None => (pixels::deflate(&plain), None),
            };
            if content.len() >= s.content.len() {
                return None;
            }
            let mut dict = s.dict.clone();
            dict.set("Filter", "FlateDecode");
            dict.remove(b"DecodeParms");
            if let Some(params) = params {
                dict.set("DecodeParms", params);
            }
            Some((*id, Stream::new(dict, content).with_compression(false)))
        })
        .collect()
}

/// Width, channels and bits of an image whose rows can be filtered.
fn image_row(doc: &Document, s: &Stream) -> Option<(usize, usize, usize)> {
    if !is(doc, s, b"Image") {
        return None;
    }
    let (width, _) = pixels::size(doc, &s.dict)?;
    let bits = number(field(doc, &s.dict, b"BitsPerComponent"))? as usize;
    Some((
        width,
        pixels::channels_of(doc, field(doc, &s.dict, b"ColorSpace"))?,
        bits,
    ))
}

/// Points all uses of identical streams (a logo stored once per page) at one copy.
fn share_duplicates(doc: &mut Document) {
    let mut seen: HashMap<u64, Vec<ObjectId>> = HashMap::new();
    let mut same: HashMap<ObjectId, ObjectId> = HashMap::new();
    for (id, object) in &doc.objects {
        let Object::Stream(s) = object else { continue };
        let mut hasher = DefaultHasher::new();
        s.content.hash(&mut hasher);
        s.dict.len().hash(&mut hasher);
        let alike = seen.entry(hasher.finish()).or_default();
        let twin = alike.iter().find(|other| {
            matches!(doc.objects.get(other), Some(Object::Stream(o)) if o.dict == s.dict && o.content == s.content)
        });
        match twin {
            Some(twin) => {
                same.insert(*id, *twin);
            }
            None => alike.push(*id),
        }
    }
    if same.is_empty() {
        return;
    }
    for object in doc.objects.values_mut() {
        redirect(object, &same);
    }
    doc.objects.retain(|id, _| !same.contains_key(id));
}

fn redirect(object: &mut Object, same: &HashMap<ObjectId, ObjectId>) {
    match object {
        Object::Reference(id) => {
            if let Some(twin) = same.get(id) {
                *id = *twin;
            }
        }
        Object::Array(a) => a.iter_mut().for_each(|o| redirect(o, same)),
        Object::Dictionary(d) => d.iter_mut().for_each(|(_, o)| redirect(o, same)),
        Object::Stream(s) => s.dict.iter_mut().for_each(|(_, o)| redirect(o, same)),
        _ => {}
    }
}

/// Document properties, XMP, and private data other programs left for themselves.
fn strip_metadata(doc: &mut Document) {
    if let Some(Object::Reference(info)) = doc.trailer.remove(b"Info") {
        doc.objects.remove(&info);
    }
    let mut gone = HashSet::new();
    for object in doc.objects.values_mut() {
        let dict = match object {
            Object::Dictionary(d) => d,
            Object::Stream(s) => &mut s.dict,
            _ => continue,
        };
        // Only the real thing: a resource could also be named "Metadata".
        if dict.has(b"Type") || dict.has(b"Subtype") {
            if let Some(Object::Reference(id)) = dict.remove(b"Metadata") {
                gone.insert(id);
            }
            dict.remove(b"PieceInfo");
        }
    }
    doc.objects.retain(|id, _| !gone.contains(id));
}

/// For a document that is edited in place: takes out what only fits the original file.
pub(super) fn ready_to_change(doc: &mut Document) {
    doc.trailer.remove(b"Encrypt");
    doc.encryption_state = None;
    doc.objects
        .retain(|_, o| !matches!(o, Object::Dictionary(d) if d.has(b"Linearized") && d.has(b"L")));
    drop_signatures(doc);
    if doc.version.as_str() < "1.5" {
        doc.version = "1.5".to_owned();
    }
}

fn drop_signatures(doc: &mut Document) {
    for object in doc.objects.values_mut() {
        if let Object::Dictionary(d) = object
            && matches!(d.get(b"FT").and_then(Object::as_name), Ok(b"Sig"))
        {
            d.remove(b"V");
        }
    }
    let Some(root) = root_id(doc) else { return };
    let form = match doc.objects.get_mut(&root) {
        Some(Object::Dictionary(catalog)) => {
            catalog.remove(b"Perms");
            match catalog.get_mut(b"AcroForm") {
                Ok(Object::Reference(id)) => Some(*id),
                Ok(Object::Dictionary(form)) => {
                    form.remove(b"SigFlags");
                    None
                }
                _ => None,
            }
        }
        _ => None,
    };
    if let Some(Object::Dictionary(form)) = form.and_then(|id| doc.objects.get_mut(&id)) {
        form.remove(b"SigFlags");
    }
}

fn root_id(doc: &Document) -> Option<ObjectId> {
    doc.trailer.get(b"Root").ok()?.as_reference().ok()
}

/// Covers every page with white in the "Saturation" blend mode: it takes the colour out of
/// whatever is below, including gradients and spot colours, and leaves text as text.
fn add_gray_layer(doc: &mut Document) {
    let state = doc.add_object(dictionary! {
        "Type" => "ExtGState", "BM" => "Saturation", "ca" => 1, "AIS" => false, "SMask" => "None",
    });
    let before = doc.add_object(Stream::new(Dictionary::new(), b"q\n".to_vec()));
    let mut endings: HashMap<usize, ObjectId> = HashMap::new();
    let pages: Vec<ObjectId> = doc
        .objects
        .iter()
        .filter(|(_, o)| matches!(o, Object::Dictionary(d) if d.has_type(b"Page")))
        .map(|(id, _)| *id)
        .collect();
    for id in pages {
        let Some(Object::Dictionary(page)) = doc.objects.get(&id) else {
            continue;
        };
        let open = usage::contents(doc, page).map_or(0, |c| usage::open_states(&c)) + 1;
        let mut resources = inherited(doc, page, b"Resources")
            .and_then(|r| dict_of(doc, r))
            .cloned()
            .unwrap_or_default();
        let mut states = dict_of(doc, field(doc, &resources, b"ExtGState"))
            .cloned()
            .unwrap_or_default();
        states.set("MechGray", state);
        resources.set("ExtGState", states);
        let mut parts = match page.get(b"Contents") {
            Ok(Object::Reference(r)) => match doc.objects.get(r) {
                Some(Object::Array(a)) => a.clone(),
                _ => vec![Object::Reference(*r)],
            },
            Ok(Object::Array(a)) => a.clone(),
            _ => Vec::new(),
        };
        let has_group = page.has(b"Group");
        let after = *endings.entry(open).or_insert_with(|| {
            let content = format!(
                "\n{}q /MechGray gs 1 g -20000 -20000 40000 40000 re f Q\n",
                "Q ".repeat(open)
            );
            doc.add_object(Stream::new(Dictionary::new(), content.into_bytes()))
        });
        parts.insert(0, before.into());
        parts.push(after.into());
        if let Some(Object::Dictionary(page)) = doc.objects.get_mut(&id) {
            page.set("Resources", resources);
            page.set("Contents", parts);
            if !has_group {
                page.set(
                    "Group",
                    dictionary! { "Type" => "Group", "S" => "Transparency", "CS" => "DeviceRGB" },
                );
            }
        }
    }
}

/// A page attribute, from the page itself or the nearest parent that has it.
fn inherited<'a>(doc: &'a Document, page: &'a Dictionary, key: &[u8]) -> Option<&'a Object> {
    let mut node = page;
    for _ in 0..64 {
        if let Ok(value) = node.get(key) {
            return Some(value);
        }
        node = dict_of(doc, node.get(b"Parent").ok()?)?;
    }
    None
}

// Reading helpers that treat anything missing or odd as null.

pub(super) fn deref<'a>(doc: &'a Document, object: &'a Object) -> &'a Object {
    doc.dereference(object).map_or(&NULL, |(_, o)| o)
}

pub(super) fn field<'a>(doc: &'a Document, dict: &'a Dictionary, key: &[u8]) -> &'a Object {
    dict.get(key).map_or(&NULL, |o| deref(doc, o))
}

pub(super) fn dict_of<'a>(doc: &'a Document, object: &'a Object) -> Option<&'a Dictionary> {
    match deref(doc, object) {
        Object::Dictionary(d) => Some(d),
        Object::Stream(s) => Some(&s.dict),
        _ => None,
    }
}

pub(super) fn array<'a>(doc: &'a Document, dict: &'a Dictionary, key: &[u8]) -> &'a [Object] {
    match field(doc, dict, key) {
        Object::Array(a) => a,
        _ => &[],
    }
}

pub(super) fn number(object: &Object) -> Option<f32> {
    match object {
        Object::Integer(i) => Some(*i as f32),
        Object::Real(r) => Some(*r as f32),
        _ => None,
    }
}

#[cfg(test)]
mod tests;
