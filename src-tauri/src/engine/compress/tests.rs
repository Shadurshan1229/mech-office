use super::*;

const LOSSLESS: CompressOptions = CompressOptions {
    dpi: None,
    quality: None,
    strip_metadata: true,
    remove_unused: true,
    grayscale: false,
};
const BALANCED: CompressOptions = CompressOptions {
    dpi: Some(150),
    quality: Some(80),
    ..LOSSLESS
};

fn no_draw(_: Vec<u8>) -> Option<image::RgbImage> {
    None
}

/// Smooth shapes with a little noise, like a scan.
fn scan(width: usize, height: usize, channels: usize) -> Vec<u8> {
    let mut noise = 7u32;
    (0..width * height * channels)
        .map(|i| {
            let (x, y) = (i / channels % width, i / channels / width);
            noise = noise.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let wave = ((x + i % channels * 40) as f64 / 60.0).sin() * (y as f64 / 45.0).cos();
            (150.0 + 80.0 * wave) as u8 + (noise >> 29) as u8
        })
        .collect()
}

fn image(width: usize, height: usize, space: &str, data: Vec<u8>) -> Stream {
    let dict = dictionary! {
        "Type" => "XObject", "Subtype" => "Image", "BitsPerComponent" => 8,
        "Width" => width as i64, "Height" => height as i64,
        "ColorSpace" => space, "Filter" => "FlateDecode",
    };
    Stream::new(dict, pixels::deflate(&data))
}

struct Sheet {
    doc: Document,
    xobjects: Dictionary,
}

impl Sheet {
    fn new() -> Self {
        Self {
            doc: Document::new(),
            xobjects: Dictionary::new(),
        }
    }

    fn add(&mut self, name: &str, stream: Stream) -> ObjectId {
        let id = self.doc.add_object(stream);
        self.xobjects.set(name, id);
        id
    }

    /// One 300 x 300 pt page with inherited resources, like many real files have.
    fn finish(mut self, content: &str) -> Prepared {
        let doc = &mut self.doc;
        let content = doc.add_object(Stream::new(Dictionary::new(), content.into()));
        let pages = doc.new_object_id();
        let xmp = Stream::new(
            dictionary! { "Type" => "Metadata", "Subtype" => "XML" },
            b"<x/>".into(),
        );
        let xmp = doc.add_object(xmp);
        let page = doc.add_object(dictionary! {
            "Type" => "Page", "Parent" => pages, "Contents" => content,
            "PieceInfo" => dictionary! { "App" => 1 },
        });
        let tree = dictionary! {
            "Type" => "Pages", "Count" => 1, "Kids" => vec![page.into()],
            "MediaBox" => vec![0.into(), 0.into(), 300.into(), 300.into()],
            "Resources" => dictionary! { "XObject" => self.xobjects },
        };
        doc.objects.insert(pages, Object::Dictionary(tree));
        let root = dictionary! {
            "Type" => "Catalog", "Pages" => pages, "Metadata" => xmp,
            "MarkInfo" => dictionary! { "Marked" => true },
        };
        let root = doc.add_object(root);
        doc.trailer.set("Root", root);
        let info = doc.add_object(dictionary! { "Author" => Object::string_literal("Somebody") });
        doc.trailer.set("Info", info);
        doc.add_object(Stream::new(Dictionary::new(), vec![9; 5000])); // used by nothing
        Prepared::new(Source::new("t".into(), self.doc).unwrap())
    }
}

fn run(p: &Prepared, options: CompressOptions) -> Document {
    p.compress(options, &no_draw, &|_| Ok(())).unwrap()
}

fn dict(doc: &Document, id: ObjectId) -> &Dictionary {
    &doc.objects[&id].as_stream().unwrap().dict
}

fn width(doc: &Document, id: ObjectId) -> i64 {
    dict(doc, id).get(b"Width").unwrap().as_i64().unwrap()
}

fn filter(doc: &Document, id: ObjectId) -> &[u8] {
    dict(doc, id).get(b"Filter").unwrap().as_name().unwrap()
}

#[test]
fn images_are_scaled_to_the_largest_size_they_are_drawn_at() {
    let mut sheet = Sheet::new();
    let pixels = scan(600, 600, 3);
    let once = sheet.add("Once", image(600, 600, "DeviceRGB", pixels.clone()));
    // The same image data again, so a shared copy would be noticed by its missing id.
    let twice = sheet.add(
        "Twice",
        image(600, 600, "DeviceRGB", scan(600, 600, 3)[..].to_vec()),
    );
    let cmyk = sheet.add("Cmyk", image(600, 600, "DeviceCMYK", scan(600, 600, 4)));
    let sharp = sheet.add("Sharp", image(600, 600, "DeviceRGB", scan(600, 600, 3)));
    let unseen = sheet.add("Unseen", image(600, 600, "DeviceRGB", pixels));
    let options = CompressOptions {
        remove_unused: false,
        ..BALANCED
    };
    let form = dictionary! {
        "Subtype" => "Form", "Matrix" => vec![2.into(), 0.into(), 0.into(), 2.into(), 0.into(), 0.into()],
    };
    sheet.add(
        "Form",
        Stream::new(form, b"q 72 0 0 72 0 0 cm /Twice Do Q".into()),
    );
    let p = sheet.finish(
        "q 72 0 0 72 10 10 cm /Once Do Q q 36 0 0 36 0 0 cm /Twice Do Q /Form Do \
         q 0 72 -72 0 100 0 cm /Cmyk Do Q q 250 0 0 250 0 0 cm /Sharp Do Q",
    );
    assert_eq!(p.image_count, 5);
    let doc = run(&p, options);
    assert_eq!(width(&doc, once), 150, "one inch at 150 DPI");
    assert_eq!(width(&doc, twice), 300, "two inches inside the form");
    assert_eq!(width(&doc, cmyk), 150, "rotated");
    assert_eq!(
        dict(&doc, cmyk)
            .get(b"ColorSpace")
            .unwrap()
            .as_name()
            .unwrap(),
        b"DeviceCMYK"
    );
    assert_eq!(width(&doc, sharp), 600, "173 DPI is close enough");
    assert_eq!(width(&doc, unseen), 600, "unknown size is not scaled");
    assert_eq!(filter(&doc, unseen), b"DCTDecode");
}

#[test]
fn line_art_masks_and_key_colours_stay_lossless() {
    let mut sheet = Sheet::new();
    let blocks: Vec<u8> = (0..600 * 600 * 3)
        .map(|i| if i / 3 % 600 / 7 % 2 == 0 { 20 } else { 230 })
        .collect();
    let chart = sheet.add("Chart", image(600, 600, "DeviceRGB", blocks));
    let mut keyed = image(600, 600, "DeviceRGB", scan(600, 600, 3));
    keyed.dict.set("Mask", vec![Object::Integer(150); 6]);
    let keyed = sheet.add("Keyed", keyed);
    let mask = sheet
        .doc
        .add_object(image(600, 600, "DeviceGray", scan(600, 600, 1)));
    let mut masked = image(600, 600, "DeviceRGB", scan(600, 600, 3));
    masked.dict.set("SMask", mask);
    let masked = sheet.add("Masked", masked);
    let p = sheet.finish("72 0 0 72 0 0 cm /Chart Do /Keyed Do /Masked Do");
    let doc = run(&p, BALANCED);
    for id in [chart, keyed] {
        assert_eq!(
            (width(&doc, id), filter(&doc, id)),
            (600, &b"FlateDecode"[..])
        );
    }
    assert_eq!(
        (width(&doc, masked), filter(&doc, masked)),
        (150, &b"DCTDecode"[..])
    );
    assert_eq!(
        (width(&doc, mask), filter(&doc, mask)),
        (150, &b"FlateDecode"[..])
    );
}

#[test]
fn lossless_cleanup_keeps_every_pixel_and_the_document_structure() {
    let mut sheet = Sheet::new();
    let pixels = scan(300, 300, 3);
    let a = sheet.add("A", image(300, 300, "DeviceRGB", pixels.clone()));
    let b = sheet.add("B", image(300, 300, "DeviceRGB", pixels.clone()));
    let p = sheet.finish("72 0 0 72 0 0 cm /A Do /B Do");
    let before = p.source.doc().objects.len();
    let doc = run(&p, LOSSLESS);
    assert!(
        doc.objects.contains_key(&a) != doc.objects.contains_key(&b),
        "stored once"
    );
    let kept = if doc.objects.contains_key(&a) { a } else { b };
    let stream = doc.objects[&kept].as_stream().unwrap();
    assert_eq!(stream.decompressed_content().unwrap(), pixels);
    // The twin, the unused stream, the metadata and the info dictionary are gone.
    assert_eq!(doc.objects.len(), before - 4);
    let root = doc.catalog().unwrap();
    assert!(root.has(b"MarkInfo") && !root.has(b"Metadata"));
    assert!(!doc.trailer.has(b"Info"));

    let keep = CompressOptions {
        strip_metadata: false,
        remove_unused: false,
        ..LOSSLESS
    };
    assert_eq!(run(&p, keep).objects.len(), before);
}

#[test]
fn the_estimate_is_close_to_the_result() {
    let mut sheet = Sheet::new();
    let mut content = String::new();
    for i in 0..30 {
        let side = 200 + i * 15;
        sheet.add(
            &format!("I{i}"),
            image(side, side, "DeviceRGB", scan(side, side, 3)),
        );
        content += &format!("q 50 0 0 50 0 {i} cm /I{i} Do Q ");
    }
    let p = sheet.finish(&content);
    for options in [
        LOSSLESS,
        BALANCED,
        CompressOptions {
            dpi: Some(96),
            quality: Some(60),
            ..LOSSLESS
        },
    ] {
        let estimate = p.estimate(options, &no_draw).unwrap() as f64;
        let mut size = Counter(0);
        structure::save(&mut run(&p, options), &mut size).unwrap();
        let ratio = estimate / size.0 as f64;
        assert!((0.8..1.25).contains(&ratio), "{options:?}: {ratio}");
    }
}

#[test]
fn stops_when_cancelled() {
    let mut sheet = Sheet::new();
    sheet.add("A", image(300, 300, "DeviceRGB", scan(300, 300, 3)));
    let p = sheet.finish("72 0 0 72 0 0 cm /A Do");
    let stopped = p.compress(BALANCED, &no_draw, &|_| Err(EngineError::Cancelled));
    assert!(matches!(stopped, Err(EngineError::Cancelled)));
}
