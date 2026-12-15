use std::fs;

use lopdf::{StringFormat, dictionary};

use super::super::convert::{ImageInput, Orient, PageSetup};
use super::super::tests::{block_on, engine};
use super::*;

struct Dir(PathBuf);

impl Dir {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("mech-images-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        Self(dir)
    }
}

impl Drop for Dir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn quiet(_: f32, _: &str) -> Result<(), EngineError> {
    Ok(())
}

fn pixels(width: usize, height: usize, layout: Layout, at: impl Fn(usize, usize) -> u8) -> Pixels {
    let n = match layout {
        Layout::Gray => 1,
        Layout::Rgb => 3,
        _ => 4,
    };
    Pixels {
        width,
        height,
        layout,
        data: (0..width * height * n).map(|i| at(i / n, i % n)).collect(),
        lossy: false,
    }
}

fn dict(width: usize, height: usize, space: Object, bits: i64, filter: &str) -> Dictionary {
    dictionary! {
        "Type" => "XObject", "Subtype" => "Image", "Width" => width as i64,
        "Height" => height as i64, "ColorSpace" => space, "BitsPerComponent" => bits,
        "Filter" => filter,
    }
}

/// 200 x 200 pt pages. Each entry draws one image at this size, in points.
fn write_pdf(path: &Path, doc: &mut Document, pages: &[&[(ObjectId, f32)]]) {
    let tree = doc.new_object_id();
    let mut kids: Vec<Object> = Vec::new();
    for images in pages {
        let mut names = Dictionary::new();
        let mut content = String::new();
        for (i, (id, size)) in images.iter().enumerate() {
            names.set(format!("I{i}"), *id);
            content += &format!("q {size} 0 0 {size} 0 0 cm /I{i} Do Q\n");
        }
        let content = doc.add_object(Stream::new(Dictionary::new(), content.into_bytes()));
        let page = dictionary! {
            "Type" => "Page", "Parent" => tree, "Contents" => content,
            "MediaBox" => vec![0.into(), 0.into(), 200.into(), 200.into()],
            "Resources" => dictionary! { "XObject" => names },
        };
        kids.push(doc.add_object(page).into());
    }
    let count = kids.len() as i64;
    let pages = dictionary! { "Type" => "Pages", "Count" => count, "Kids" => kids };
    doc.objects.insert(tree, pages.into());
    let root = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => tree });
    doc.trailer.set("Root", root);
    doc.save(path).unwrap();
}

#[test]
fn lists_and_exports_every_kind_of_image() {
    let dir = Dir::new();
    let mut doc = Document::with_version("1.7");
    let photo = pixels(120, 90, Layout::Rgb, |i, c| (i % 120 + c * 40) as u8);
    let jpeg = photo.to_jpeg(85).unwrap();
    let rgb = || Object::from("DeviceRGB");
    let jpeg_stream = || Stream::new(dict(120, 90, rgb(), 8, "DCTDecode"), jpeg.clone());
    let first = doc.add_object(jpeg_stream());
    let twin = doc.add_object(jpeg_stream());

    // A logo: solid on the left, see-through on the right.
    let logo = pixels(80, 70, Layout::Rgb, |i, c| {
        [10, 200, 90][c] + (i / 80) as u8 % 7
    });
    let mask = pixels(
        80,
        70,
        Layout::Gray,
        |i, _| if i % 80 < 40 { 255 } else { 0 },
    );
    let gray = Object::from("DeviceGray");
    let mask = Stream::new(
        dict(80, 70, gray, 8, "FlateDecode"),
        pixels::deflate(&mask.data),
    );
    let mask = doc.add_object(mask);
    let mut logo_dict = dict(80, 70, rgb(), 8, "FlateDecode");
    logo_dict.set("SMask", mask);
    let logo_id = doc.add_object(Stream::new(logo_dict, pixels::deflate(&logo.data)));

    // Four colours at two bits per pixel.
    let palette = vec![200, 30, 30, 30, 200, 30, 30, 30, 200, 250, 250, 10];
    let indexed = vec![
        "Indexed".into(),
        rgb(),
        3.into(),
        Object::String(palette.clone(), StringFormat::Hexadecimal),
    ];
    let icon: Vec<u8> = vec![0b00_01_10_11; 4 * 16];
    let icon = Stream::new(
        dict(16, 16, indexed.into(), 2, "FlateDecode"),
        pixels::deflate(&icon),
    );
    let icon = doc.add_object(icon);

    let cmyk = pixels(100, 100, Layout::Cmyk, |_, c| if c == 1 { 255 } else { 0 });
    let cmyk = cmyk.to_jpeg(90).unwrap();
    let cmyk = doc.add_object(Stream::new(
        dict(100, 100, "DeviceCMYK".into(), 8, "DCTDecode"),
        cmyk,
    ));
    let jp2 = fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/pattern.jp2"));
    let jp2 = jp2.unwrap();
    let ihdr = jp2.windows(4).position(|w| w == b"ihdr").unwrap() + 4;
    let side = |at: usize| u32::from_be_bytes(jp2[at..at + 4].try_into().unwrap()) as usize;
    let (jw, jh) = (side(ihdr + 4), side(ihdr));
    let jpx = doc.add_object(Stream::new(
        dict(jw, jh, rgb(), 8, "JPXDecode"),
        jp2.clone(),
    ));
    let fax = doc.add_object(Stream::new(
        dictionary! {
            "Type" => "XObject", "Subtype" => "Image", "Width" => 64, "Height" => 64,
            "ImageMask" => true, "BitsPerComponent" => 1,
        },
        [0x0F_u8; 8 * 64].to_vec(),
    ));
    let path = dir.0.join("in.pdf");
    let pages: &[&[(ObjectId, f32)]] = &[
        &[(logo_id, 50.0), (first, 200.0)],
        &[(first, 60.0), (twin, 60.0), (icon, 20.0)],
        &[(cmyk, 60.0), (jpx, 60.0), (fax, 60.0)],
    ];
    write_pdf(&path, &mut doc, pages);
    let before = fs::read(&path).unwrap();

    let e = engine();
    let pdf = block_on(e.open(path.clone())).unwrap();
    let list = e.list_images(&pdf.doc_id).unwrap();
    let seen: Vec<_> = list
        .iter()
        .map(|i| (i.page, i.width_px, i.format, i.duplicate, i.background))
        .collect();
    assert_eq!(
        seen,
        [
            (1, 80, "png", false, false),
            (1, 120, "jpg", false, true),
            (2, 120, "jpg", true, false),
            (2, 16, "png", false, false),
            (3, 100, "jpg", false, false),
            (3, jw, "jp2", false, false),
            (3, 64, "png", false, false),
        ],
        "in the order they are drawn, without the mask, reuse listed once"
    );

    let wanted: Vec<ImageExport> = list
        .iter()
        .map(|i| ImageExport {
            id: i.id,
            name: format!("{}-{}.{{ext}}", i.page, i.id),
        })
        .collect();
    let export = |format, folder: &str| {
        e.export_images(&pdf.doc_id, &wanted, format, &dir.0, Some(folder), &quiet)
            .unwrap()
    };

    let files = export(ImageFormat::Original, "original");
    assert_eq!(files[1], dir.0.join("original").join("1-1.jpg"));
    assert_eq!(fs::read(&files[1]).unwrap(), jpeg, "byte for byte");
    assert_eq!(fs::read(&files[5]).unwrap(), jp2, "byte for byte");
    let got = image::open(&files[0]).unwrap().into_rgba8();
    for (i, p) in got.pixels().enumerate() {
        assert_eq!(p.0[..3], logo.data[i * 3..][..3], "exact colours");
        assert_eq!(p.0[3], if i % 80 < 40 { 255 } else { 0 });
    }
    let got = image::open(&files[3]).unwrap().into_rgb8();
    assert_eq!(got.dimensions(), (16, 16));
    for (x, _, p) in got.enumerate_pixels() {
        assert_eq!(p.0, palette[x as usize % 4 * 3..][..3], "exact palette");
    }
    let got = image::open(&files[6]).unwrap().into_luma8();
    assert_eq!((got.get_pixel(0, 9).0, got.get_pixel(4, 9).0), ([0], [255]));

    let files = export(ImageFormat::Png, "png");
    assert!(files.iter().all(|f| f.extension().unwrap() == "png"));
    let magenta = image::open(&files[4]).unwrap().into_rgb8();
    let p = magenta.get_pixel(50, 50).0;
    assert!(p[0] > 180 && p[1] < 90 && p[2] > 90, "magenta: {p:?}");

    let files = export(ImageFormat::Jpg, "jpg");
    assert_eq!(
        fs::read(&files[1]).unwrap(),
        jpeg,
        "a JPEG is not encoded again"
    );
    for f in &files {
        let bytes = fs::read(f).unwrap();
        assert!(bytes.starts_with(&[0xFF, 0xD8]), "{f:?}");
        jpeg_decoder::Decoder::new(bytes.as_slice())
            .decode()
            .unwrap();
    }

    for i in &list {
        let t = e.preview_image(&pdf.doc_id, i.id, 60).unwrap();
        assert!(t.width_px.max(t.height_px) <= 60 && t.path.exists());
    }
    assert!(export_fails_cleanly(e, &pdf.doc_id, &dir.0));
    assert_eq!(fs::read(&path).unwrap(), before, "the PDF is untouched");
    block_on(e.close(&pdf.doc_id)).unwrap();
    assert!(e.images.lock().unwrap().is_none(), "memory is given back");
}

fn export_fails_cleanly(e: &Engine, doc_id: &str, dir: &Path) -> bool {
    let wanted: Vec<ImageExport> = (0..40)
        .map(|i| ImageExport {
            id: i % 5,
            name: format!("{i}"),
        })
        .collect();
    let stop = |done: f32, _: &str| (done < 0.5).then_some(()).ok_or(EngineError::Cancelled);
    let result = e.export_images(
        doc_id,
        &wanted,
        ImageFormat::Original,
        dir,
        Some("stopped"),
        &stop,
    );
    matches!(result, Err(EngineError::Cancelled)) && !dir.join("stopped").exists()
}

const SETUP: PageSetup = PageSetup {
    a4: false,
    orientation: Orient::Auto,
    margin_mm: 0.0,
};

#[test]
fn images_become_pages_and_come_back_unchanged() {
    let dir = Dir::new();
    let e = engine();
    let photo = pixels(300, 200, Layout::Rgb, |i, c| {
        if i % 300 < 150 {
            [230, 40, 40][c]
        } else {
            [40, 40, 230][c]
        }
    });
    let jpeg = photo.to_jpeg(92).unwrap();
    let cmyk = pixels(64, 64, Layout::Cmyk, |_, c| if c == 0 { 255 } else { 0 });
    let clear: Vec<u8> = (0..300 * 200)
        .map(|i| if i < 30_000 { 0 } else { 255 })
        .collect();
    let write = |name: &str, bytes: &[u8]| {
        let path = dir.0.join(name);
        fs::write(&path, bytes).unwrap();
        path
    };
    let png = encode_png(&photo, None, None, None).unwrap();
    let paths = [
        write("a.jpg", &jpeg),
        write("b.png", &png),
        write(
            "clear.png",
            &encode_png(&photo, Some(&clear), None, None).unwrap(),
        ),
        write("print.jpeg", &cmyk.to_jpeg(90).unwrap()),
    ];
    for path in &paths[..3] {
        let picked = e.open_image(path, 150).unwrap();
        assert_eq!((picked.width_px, picked.height_px), (300, 200));
        let preview = image::open(&picked.preview_path).unwrap().into_rgb8();
        assert_eq!(preview.dimensions(), (150, 100));
        let p = preview.get_pixel(30, 80).0;
        assert!(p[0] > 200 && p[2] < 70, "left is red: {p:?}");
    }

    let inputs: Vec<ImageInput> = paths
        .iter()
        .enumerate()
        .map(|(i, path)| ImageInput {
            path: path.clone(),
            rotation: if i == 1 { 90 } else { 0 },
        })
        .collect();
    let out = e
        .images_to_pdf(&inputs, SETUP, &dir.0.join("out.pdf"), &quiet)
        .unwrap();
    let pdf = block_on(e.open(out)).unwrap();
    assert_eq!(
        pdf.page_sizes,
        [[300.0, 200.0], [200.0, 300.0], [300.0, 200.0], [64.0, 64.0]]
    );
    let page = block_on(e.render_page(&pdf.doc_id, 1, 1.0)).unwrap();
    let page = image::open(page.path).unwrap().into_rgb8();
    assert_eq!(page.get_pixel(100, 30).0, [230, 40, 40], "turned clockwise");
    let page = block_on(e.render_page(&pdf.doc_id, 2, 1.0)).unwrap();
    let page = image::open(page.path).unwrap().into_rgb8();
    assert_eq!(
        page.get_pixel(50, 50).0,
        [255; 3],
        "see-through shows paper"
    );
    assert_eq!(page.get_pixel(50, 150).0, [230, 40, 40]);

    // Out again: the JPEG is the same file, the PNG has the same pixels.
    let list = e.list_images(&pdf.doc_id).unwrap();
    assert_eq!(list.len(), 4);
    let wanted: Vec<ImageExport> = (0..4)
        .map(|id| ImageExport {
            id,
            name: id.to_string(),
        })
        .collect();
    let format = ImageFormat::Original;
    let files = e
        .export_images(&pdf.doc_id, &wanted, format, &dir.0, None, &quiet)
        .unwrap();
    assert_eq!(fs::read(&files[0]).unwrap(), jpeg);
    let back = image::open(&files[1]).unwrap().into_rgb8();
    assert_eq!(back.into_raw(), photo.data);
    let back = image::open(&files[2]).unwrap().into_rgba8();
    assert!(back.pixels().map(|p| p[3]).eq(clear.iter().copied()));
    block_on(e.close(&pdf.doc_id)).unwrap();

    let text = write("notes.png", b"not a picture");
    let error = e.open_image(&text, 100).unwrap_err();
    assert_eq!(error.code(), "not_an_image");
    assert_eq!(
        e.open_image(&dir.0.join("gone.jpg"), 100)
            .unwrap_err()
            .code(),
        "not_found"
    );
}

#[test]
fn pages_become_images_at_the_chosen_resolution() {
    let dir = Dir::new();
    let e = engine();
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/mixed-sizes.pdf");
    let pdf = block_on(e.open(fixture)).unwrap();
    let pages: Vec<(u32, String)> = [0, 3].map(|i| (i, format!("p{}.{{ext}}", i + 1))).into();
    let save = |pages: &[(u32, String)], format, dpi| {
        e.pages_to_images(&pdf.doc_id, pages, format, dpi, &dir.0, None, &quiet)
    };
    let files = save(&pages, ImageFormat::Png, 150).unwrap();
    assert_eq!(files, [dir.0.join("p1.png"), dir.0.join("p4.png")]);
    let size = |i: usize| image::open(&files[i]).unwrap().into_rgb8().dimensions();
    assert_eq!((size(0), size(1)), ((1240, 1754), (625, 625)));
    let reader = png::Decoder::new(std::io::BufReader::new(fs::File::open(&files[0]).unwrap()));
    let dims = reader.read_info().unwrap().info().pixel_dims.unwrap();
    assert_eq!(dims.xppu, 5906, "150 dpi");

    let files = save(&pages, ImageFormat::Jpg, 300).unwrap();
    let bytes = fs::read(&files[0]).unwrap();
    let mut decoder = jpeg_decoder::Decoder::new(bytes.as_slice());
    decoder.read_info().unwrap();
    assert_eq!(decoder.info().unwrap().width, 2479);

    // Larger than the page view ever draws.
    let files = save(&pages[..1], ImageFormat::Jpg, 600).unwrap();
    let bytes = fs::read(&files[0]).unwrap();
    let mut decoder = jpeg_decoder::Decoder::new(bytes.as_slice());
    decoder.read_info().unwrap();
    assert_eq!(decoder.info().unwrap().height, 7017);
    let missing = save(&[(9, "x".into())], ImageFormat::Png, 72);
    assert!(matches!(missing, Err(EngineError::PageOutOfRange(10))));
    block_on(e.close(&pdf.doc_id)).unwrap();
}

#[test]
#[ignore = "needs a folder of PDFs in MECH_PDF_DIR"]
fn real_files_give_up_their_images() {
    let folder = std::env::var("MECH_PDF_DIR").expect("MECH_PDF_DIR");
    let e = engine();
    for path in fs::read_dir(folder).unwrap().flatten().map(|f| f.path()) {
        let Ok(pdf) = block_on(e.open(path.clone())) else {
            println!("{path:?}: not opened");
            continue;
        };
        let start = std::time::Instant::now();
        let list = e.list_images(&pdf.doc_id).unwrap();
        let listed = start.elapsed();
        let dir = Dir::new();
        for image in list.iter().filter(|i| !i.duplicate) {
            let wanted = [ImageExport {
                id: image.id,
                name: format!("{}-{}", image.page, image.id),
            }];
            for format in [ImageFormat::Original, ImageFormat::Png, ImageFormat::Jpg] {
                if let Err(error) =
                    e.export_images(&pdf.doc_id, &wanted, format, &dir.0, None, &quiet)
                {
                    println!("  {format:?} {image:?}: {error}");
                }
            }
        }
        let files = fs::read_dir(&dir.0).unwrap().count();
        println!(
            "{:?}: {} images, {files} files, listed in {listed:?}, all in {:?}",
            path.file_name().unwrap(),
            list.len(),
            start.elapsed()
        );
        block_on(e.close(&pdf.doc_id)).unwrap();
    }
}
