use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Instant;

use super::*;

pub(super) fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures")
        .join(name)
}

/// PDFium can only be loaded once per process, so all tests share one engine.
pub(super) fn engine() -> &'static Engine {
    static ENGINE: OnceLock<Engine> = OnceLock::new();
    ENGINE.get_or_init(|| {
        let lib = Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/pdfium");
        Engine::start(&lib, &std::env::temp_dir().join("mech-office-tests"))
            .expect("engine starts (run: npm run setup:pdfium)")
    })
}

pub(super) fn block_on<F: std::future::Future>(f: F) -> F::Output {
    tokio::runtime::Builder::new_current_thread()
        .build()
        .unwrap()
        .block_on(f)
}

#[test]
fn opens_and_renders_a_page() {
    block_on(async {
        let e = engine();
        let pdf = e.open(fixture("text-12p.pdf")).await.unwrap();
        assert_eq!(pdf.page_count, 12);
        assert!(!pdf.encrypted);
        assert_eq!(pdf.page_sizes[0], [595.0, 842.0]);

        let page = e.render_page(&pdf.doc_id, 0, 2.0).await.unwrap();
        assert_eq!((page.width_px, page.height_px), (1190, 1684));
        let img = image::open(&page.path).unwrap().into_rgb8();
        assert_eq!(img.get_pixel(2, 2).0, [255, 255, 255], "paper is white");
        assert!(img.pixels().any(|p| p.0 == [0, 0, 0]), "text was drawn");
        // The orange bar near the bottom left proves position and colour channel order.
        let bar = img.get_pixel(200, 1684 - 104).0;
        assert!(
            bar[0] > 240 && (80..110).contains(&bar[1]) && bar[2] < 50,
            "got {bar:?}"
        );

        let again = e.render_page(&pdf.doc_id, 0, 2.0).await.unwrap();
        assert_eq!(again, page, "second call is cached");
        let missing = e.render_page(&pdf.doc_id, 12, 1.0).await;
        assert!(matches!(missing, Err(EngineError::PageOutOfRange(13))));

        e.close(&pdf.doc_id).await.unwrap();
        assert!(!page.path.exists(), "renders are deleted on close");
        let closed = e.render_page(&pdf.doc_id, 0, 2.0).await;
        assert!(matches!(closed, Err(EngineError::DocumentClosed)));
    });
}

#[test]
fn reports_sizes_after_page_rotation() {
    block_on(async {
        let e = engine();
        let pdf = e.open(fixture("mixed-sizes.pdf")).await.unwrap();
        assert_eq!(
            pdf.page_sizes,
            [
                [595.0, 842.0],
                [842.0, 595.0],
                [842.0, 595.0],
                [300.0, 300.0]
            ]
        );
        for i in 0..4 {
            let [w, h] = pdf.page_sizes[i as usize];
            let t = e.render_thumb(&pdf.doc_id, i, 192).await.unwrap();
            assert_eq!(t.width_px, 192);
            assert_eq!(t.height_px, (192.0 * h / w).round() as u32);
        }
        e.close(&pdf.doc_id).await.unwrap();
    });
}

#[test]
fn bad_files_fail_with_a_clear_reason() {
    block_on(async {
        let e = engine();
        let code = |r: Result<OpenedPdf, EngineError>| r.unwrap_err().code();
        assert_eq!(
            code(e.open(fixture("encrypted.pdf")).await),
            "password_required"
        );
        assert_eq!(code(e.open(fixture("broken-xref.pdf")).await), "damaged");
        assert_eq!(code(e.open(fixture("nope.pdf")).await), "not_found");
        assert_eq!(code(e.open(fixture("")).await), "damaged");
    });
}

#[test]
fn fifty_pages_show_the_first_page_within_a_second() {
    block_on(async {
        let e = engine();
        let start = Instant::now();
        let pdf = e.open(fixture("text-50p.pdf")).await.unwrap();
        let opened = start.elapsed();
        e.render_page(&pdf.doc_id, 0, 2.667).await.unwrap();
        let first = start.elapsed();
        for i in 0..50 {
            e.render_thumb(&pdf.doc_id, i, 192).await.unwrap();
        }
        println!(
            "open {opened:?}, first page {first:?}, all 50 thumbs {:?}",
            start.elapsed()
        );
        assert!(first.as_millis() < 1000, "first page took {first:?}");
        e.close(&pdf.doc_id).await.unwrap();
    });
}

const KEEP: write::WriteOptions = write::WriteOptions {
    keep_bookmarks_and_links: true,
    bookmark_per_file: true,
    normalize_a4: false,
    keep_attachments: false,
};

pub(super) fn no_progress(_: f32, _: &str) -> Result<(), EngineError> {
    Ok(())
}

pub(super) fn out_dir() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("mech-office-out-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn plan(list: &[(&OpenedPdf, u32, i32)]) -> Vec<write::PageRef> {
    list.iter()
        .map(|(pdf, source_index, rotation)| write::PageRef {
            source_doc_id: pdf.doc_id.clone(),
            source_index: *source_index,
            rotation: *rotation,
        })
        .collect()
}

/// Mean difference per channel at a quarter of the size. Rotated text is smoothed differently,
/// which averages out when scaled down.
fn difference(a: &image::RgbImage, b: &image::RgbImage) -> f64 {
    let small = |i: &image::RgbImage| image::imageops::thumbnail(i, i.width() / 4, i.height() / 4);
    let (a, b) = (small(a), small(b));
    let total: u64 = a
        .iter()
        .zip(b.iter())
        .map(|(x, y)| u64::from(x.abs_diff(*y)))
        .sum();
    total as f64 / a.len() as f64
}

/// Merges three files in mixed order and compares every output page, as drawn by PDFium, with
/// the page it came from.
#[test]
fn merged_pages_look_like_their_sources() {
    let e = engine();
    let dir = out_dir();
    let open = |name: &str| block_on(e.open(fixture(name))).unwrap();
    let (a, b, c) = (
        open("text-12p.pdf"),
        open("mixed-sizes.pdf"),
        open("forms.pdf"),
    );
    let pages = plan(&[
        (&c, 1, 0),
        (&a, 11, 90),
        (&b, 2, 180),
        (&a, 0, 0),
        (&b, 3, 270),
        (&c, 0, 0),
        (&a, 0, 0),
    ]);
    let before = std::fs::read(fixture("text-12p.pdf")).unwrap();
    let target = dir.join("merged.pdf");
    let out = e
        .write_page_plan(&pages, &target, KEEP, &no_progress)
        .unwrap();
    assert_eq!(out, target);
    let second = e
        .write_page_plan(&pages, &target, KEEP, &no_progress)
        .unwrap();
    assert_eq!(second, dir.join("merged (2).pdf"), "never replaces a file");

    let merged = block_on(e.open(out)).unwrap();
    assert_eq!(merged.page_count as usize, pages.len());
    for (i, p) in pages.iter().enumerate() {
        let got = block_on(e.render_page(&merged.doc_id, i as u32, 1.0)).unwrap();
        let want = block_on(e.render_page(&p.source_doc_id, p.source_index, 1.0)).unwrap();
        let got = image::open(&got.path).unwrap().into_rgb8();
        let want = image::open(&want.path).unwrap();
        let want = match p.rotation {
            90 => want.rotate90(),
            180 => want.rotate180(),
            270 => want.rotate270(),
            _ => want,
        }
        .into_rgb8();
        assert_eq!(got.dimensions(), want.dimensions(), "page {i}");
        let same = difference(&got, &want);
        let wrong = difference(&got, &image::imageops::rotate180(&want));
        assert!(
            same * 10.0 < wrong,
            "page {i}: {same} from its source, {wrong} from the same page upside down"
        );
    }
    assert_eq!(std::fs::read(fixture("text-12p.pdf")).unwrap(), before);

    for id in [a.doc_id, b.doc_id, c.doc_id, merged.doc_id] {
        block_on(e.close(&id)).unwrap();
    }
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn split_writes_each_part_and_cleans_up_when_cancelled() {
    let e = engine();
    let dir = out_dir();
    let pdf = block_on(e.open(fixture("text-12p.pdf"))).unwrap();
    let part = |start, end, name: &str| write::SplitPart {
        start,
        end,
        name: name.into(),
    };
    let parts = [part(1, 4, "a"), part(5, 9, "a"), part(12, 12, "b.pdf")];
    let paths = e
        .split_pdf(&pdf.doc_id, &parts, &dir, Some("parts"), true, &no_progress)
        .unwrap();
    let names: Vec<_> = paths
        .iter()
        .map(|p| p.strip_prefix(&dir).unwrap().to_owned())
        .collect();
    let folder = Path::new("parts");
    assert_eq!(
        names,
        [
            folder.join("a.pdf"),
            folder.join("a (2).pdf"),
            folder.join("b.pdf")
        ]
    );
    for (path, count) in paths.iter().zip([4, 5, 1]) {
        let out = block_on(e.open(path.clone())).unwrap();
        assert_eq!(out.page_count, count);
        block_on(e.close(&out.doc_id)).unwrap();
    }

    let cancel_late = |done: f32, _: &str| {
        if done > 0.5 {
            Err(EngineError::Cancelled)
        } else {
            Ok(())
        }
    };
    let stopped = e.split_pdf(&pdf.doc_id, &parts, &dir, Some("parts"), true, &cancel_late);
    assert_eq!(stopped.unwrap_err().code(), "cancelled");
    let bad = e.split_pdf(
        &pdf.doc_id,
        &[part(1, 2, "x"), part(12, 13, "y")],
        &dir,
        None,
        true,
        &no_progress,
    );
    assert_eq!(bad.unwrap_err().code(), "page_out_of_range");
    let left: Vec<_> = std::fs::read_dir(&dir).unwrap().collect();
    assert_eq!(left.len(), 1, "only the first result is left");
    block_on(e.close(&pdf.doc_id)).unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn refuses_a_source_that_changed_or_vanished() {
    let e = engine();
    let dir = out_dir();
    let path = dir.join("doc.pdf");
    std::fs::copy(fixture("mixed-sizes.pdf"), &path).unwrap();
    let pdf = block_on(e.open(path.clone())).unwrap();
    let pages = plan(&[(&pdf, 0, 0)]);
    let save = |to: &Path| {
        e.write_page_plan(&pages, to, KEEP, &no_progress)
            .unwrap_err()
            .code()
    };
    assert_eq!(save(&dir.join("gone/out.pdf")), "folder_missing");
    // PDFium may keep the file open, so only append to it.
    let mut bytes = std::fs::read(&path).unwrap();
    bytes.push(b'\n');
    if std::fs::write(&path, bytes).is_ok() {
        assert_eq!(save(&dir.join("out.pdf")), "source_changed");
    }
    block_on(e.close(&pdf.doc_id)).unwrap();
    assert_eq!(save(&dir.join("out.pdf")), "document_closed");
    std::fs::remove_dir_all(dir).unwrap();
}

const BALANCED: compress::CompressOptions = compress::CompressOptions {
    dpi: Some(150),
    quality: Some(80),
    strip_metadata: true,
    remove_unused: true,
    grayscale: false,
};
const LIGHT: compress::CompressOptions = compress::CompressOptions {
    dpi: None,
    quality: None,
    ..BALANCED
};

/// A scan as a copier makes it: every page one noisy 300 DPI JPEG. Then one page with a print
/// (CMYK) photo and a JPEG 2000 image.
fn write_scan(e: &Engine, path: &Path, pages: u32) {
    use jpeg_encoder::{ColorType, Encoder};
    use lopdf::{Dictionary, Document, Object, Stream, dictionary};

    let source = block_on(e.open(fixture("text-12p.pdf"))).unwrap();
    let mut doc = Document::new();
    let tree = doc.new_object_id();
    let mut kids: Vec<Object> = Vec::new();
    let mut add_page = |doc: &mut Document, images: Dictionary, content: String| {
        let content = doc.add_object(Stream::new(Dictionary::new(), content.into_bytes()));
        let page = dictionary! {
            "Type" => "Page", "Parent" => tree, "Contents" => content,
            "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()],
            "Resources" => dictionary! { "XObject" => images },
        };
        kids.push(doc.add_object(page).into());
    };
    let photo = |width: i64, height: i64, space: &str, filter: &str, data: Vec<u8>| {
        let dict = dictionary! {
            "Type" => "XObject", "Subtype" => "Image", "Width" => width, "Height" => height,
            "BitsPerComponent" => 8, "ColorSpace" => space, "Filter" => filter,
        };
        Stream::new(dict, data)
    };
    let mut noise = 1u32;
    for i in 0..pages {
        let page = block_on(e.render_page(&source.doc_id, i % 12, 300.0 / 72.0)).unwrap();
        let mut img = image::open(&page.path).unwrap().into_rgb8();
        for v in img.iter_mut() {
            noise = noise.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            *v = (f32::from(*v) * 0.9 + (noise >> 27) as f32) as u8;
        }
        let (w, h) = img.dimensions();
        let mut jpeg = Vec::new();
        Encoder::new(&mut jpeg, 88)
            .encode(&img, w as u16, h as u16, ColorType::Rgb)
            .unwrap();
        let scan = photo(w.into(), h.into(), "DeviceRGB", "DCTDecode", jpeg);
        let scan = doc.add_object(scan);
        add_page(
            &mut doc,
            dictionary! { "S" => scan },
            "q 595 0 0 842 0 0 cm /S Do Q".into(),
        );
    }
    // Ink values: a cyan to magenta ramp. The encoder inverts them, as Photoshop does.
    let inks: Vec<u8> = (0..800 * 800u32)
        .flat_map(|i| [(i % 800 / 4) as u8, (i / 800 / 4) as u8, 30, 10])
        .collect();
    let mut jpeg = Vec::new();
    Encoder::new(&mut jpeg, 95)
        .encode(&inks, 800, 800, ColorType::CmykAsYcck)
        .unwrap();
    let mut print = photo(800, 800, "DeviceCMYK", "DCTDecode", jpeg);
    print.dict.set(
        "Decode",
        [1, 0, 1, 0, 1, 0, 1, 0].map(Object::Integer).to_vec(),
    );
    let print = doc.add_object(print);
    let jpx = std::fs::read(fixture("pattern.jp2")).unwrap();
    let jpx = doc.add_object(photo(480, 480, "DeviceRGB", "JPXDecode", jpx));
    add_page(
        &mut doc,
        dictionary! { "P" => print, "J" => jpx },
        "q 200 0 0 200 50 50 cm /P Do Q q 100 0 0 100 300 400 cm /J Do Q".into(),
    );
    let count = kids.len() as i64;
    let node = dictionary! { "Type" => "Pages", "Count" => count, "Kids" => kids };
    doc.objects.insert(tree, Object::Dictionary(node));
    let root = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => tree });
    doc.trailer.set("Root", root);
    doc.save(path).unwrap();
    block_on(e.close(&source.doc_id)).unwrap();
}

/// The Phase 4 goal: a scan-heavy 18 MB file loses at least 60% on Balanced.
#[test]
fn a_big_scan_loses_most_of_its_size_and_looks_the_same() {
    let e = engine();
    let dir = out_dir();
    let path = dir.join("scan.pdf");
    write_scan(e, &path, 8);
    let before = std::fs::read(&path).unwrap();
    let pdf = block_on(e.open(path.clone())).unwrap();

    let start = Instant::now();
    let estimate = e.estimate_compress(&pdf.doc_id, BALANCED).unwrap();
    let estimated = start.elapsed();
    assert_eq!(estimate.image_count, 10);
    let target = dir.join("small.pdf");
    let start = Instant::now();
    let out = e.compress_pdf(&pdf.doc_id, BALANCED, &target, &no_progress);
    let out = out.unwrap().expect("smaller");
    let size = std::fs::metadata(&out).unwrap().len();
    println!(
        "{} -> {size} bytes, estimate {} in {estimated:?}, compressed in {:?}",
        before.len(),
        estimate.est_bytes,
        start.elapsed()
    );
    assert!(before.len() > 10_000_000, "the test file is a big one");
    assert!((size as f64) < before.len() as f64 * 0.4);
    assert!((0.85..1.15).contains(&(estimate.est_bytes as f64 / size as f64)));
    assert_eq!(std::fs::read(&path).unwrap(), before, "original untouched");

    let small = block_on(e.open(out)).unwrap();
    assert_eq!(small.page_sizes, pdf.page_sizes);
    let load = |p: &Path| image::open(p).unwrap().into_rgb8();
    for i in [0, 8] {
        let want = load(&block_on(e.render_page(&pdf.doc_id, i, 1.0)).unwrap().path);
        let got = load(&block_on(e.render_page(&small.doc_id, i, 1.0)).unwrap().path);
        let preview = e.preview_compressed(&pdf.doc_id, i, 1.0, BALANCED).unwrap();
        assert!(difference(&got, &want) < 1.5, "page {i}");
        assert!(difference(&load(&preview.path), &got) < 0.1, "preview {i}");
    }
    if let Ok(keep) = std::env::var("MECH_KEEP_DIR") {
        std::fs::copy(&path, Path::new(&keep).join("scan.pdf")).unwrap();
        std::fs::copy(&target, Path::new(&keep).join("scan - small.pdf")).unwrap();
    }

    // A second round has nothing left to gain, so nothing is saved.
    let again = e.compress_pdf(
        &small.doc_id,
        BALANCED,
        &dir.join("again.pdf"),
        &no_progress,
    );
    assert_eq!(again.unwrap(), None);
    assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 2);

    for id in [pdf.doc_id, small.doc_id] {
        block_on(e.close(&id)).unwrap();
    }
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn grayscale_takes_the_colour_out_of_everything() {
    let e = engine();
    let dir = out_dir();
    let path = dir.join("scan.pdf");
    write_scan(e, &path, 1);
    let gray = compress::CompressOptions {
        grayscale: true,
        ..BALANCED
    };
    for source in [path, fixture("text-12p.pdf"), fixture("mixed-sizes.pdf")] {
        let pdf = block_on(e.open(source)).unwrap();
        let out = e.compress_pdf(&pdf.doc_id, gray, &dir.join("gray.pdf"), &no_progress);
        let out = block_on(e.open(out.unwrap().expect("smaller"))).unwrap();
        for i in 0..out.page_count.min(4) {
            let page = block_on(e.render_page(&out.doc_id, i, 1.0)).unwrap();
            let image = image::open(page.path).unwrap().into_rgb8();
            let colour = image.pixels().map(|p| {
                let [r, g, b] = p.0;
                r.max(g).max(b) - r.min(g).min(b)
            });
            assert!(colour.max().unwrap() <= 6, "page {i} still has colour");
            assert!(image.pixels().any(|p| p[0] < 60), "page {i} is not blank");
            assert!(image.pixels().any(|p| p[0] > 200), "page {i} has paper");
        }
        block_on(e.close(&out.doc_id)).unwrap();
        block_on(e.close(&pdf.doc_id)).unwrap();
    }
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn compressed_text_can_still_be_copied() {
    let e = engine();
    let dir = out_dir();
    let pdf = block_on(e.open(fixture("text-12p.pdf"))).unwrap();
    let out = e.compress_pdf(&pdf.doc_id, BALANCED, &dir.join("t.pdf"), &no_progress);
    let copy = block_on(e.open(out.unwrap().expect("smaller"))).unwrap();
    let text = |id: &str| {
        let id = id.to_owned();
        e.call_blocking(move |s| {
            let pages = s.doc(&id)?.pages();
            Ok(pages
                .iter()
                .map(|p| p.text().unwrap().all())
                .collect::<Vec<_>>())
        })
        .unwrap()
    };
    let before = text(&pdf.doc_id);
    assert!(before[0].contains("Line 1 of page 1"));
    assert_eq!(text(&copy.doc_id), before);
    block_on(e.close(&pdf.doc_id)).unwrap();
    block_on(e.close(&copy.doc_id)).unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

/// Opt-in: compresses every file in a folder with Light and Balanced. The engine's own check
/// compares the result with the original.
#[test]
#[ignore = "needs a folder of PDFs in MECH_PDF_DIR"]
fn real_files_survive_compression() {
    let e = engine();
    let dir = out_dir();
    let folder = std::env::var("MECH_PDF_DIR").expect("MECH_PDF_DIR is set");
    let mut failures = Vec::new();
    for entry in std::fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        let Ok(pdf) = block_on(e.open(path)) else {
            continue;
        };
        for (label, options) in [("light", LIGHT), ("balanced", BALANCED)] {
            let start = Instant::now();
            let estimate = e.estimate_compress(&pdf.doc_id, options);
            let target = dir.join(format!("{label} {name}"));
            match e.compress_pdf(&pdf.doc_id, options, &target, &no_progress) {
                Ok(out) => println!(
                    "{name}: {label} {} -> {:?}, estimate {:?}, {:?}",
                    pdf.size_bytes,
                    out.map(|p| std::fs::metadata(p).unwrap().len()),
                    estimate.map(|e| e.est_bytes).ok(),
                    start.elapsed()
                ),
                Err(err) => {
                    println!("{name}: {label} {err}");
                    if err.code() != "restricted" {
                        failures.push(name.clone());
                    }
                }
            }
        }
        block_on(e.close(&pdf.doc_id)).unwrap();
    }
    std::fs::remove_dir_all(dir).unwrap();
    assert!(failures.is_empty(), "failed: {failures:?}");
}

/// Opt-in check against real files. Merges each file with its pages reversed, then compares
/// every page. `MECH_PDF_DIR=<folder> cargo test real_files -- --ignored --nocapture`
#[test]
#[ignore = "needs a folder of PDFs in MECH_PDF_DIR"]
fn real_files_survive_a_rewrite() {
    let e = engine();
    let dir = out_dir();
    let folder = std::env::var("MECH_PDF_DIR").expect("MECH_PDF_DIR is set");
    let mut failures = Vec::new();
    for entry in std::fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        let size = std::fs::metadata(&path).unwrap().len();
        let pdf = match block_on(e.open(path)) {
            Ok(pdf) => pdf,
            Err(err) => {
                println!("{name}: not opened ({})", err.code());
                continue;
            }
        };
        let order: Vec<_> = (0..pdf.page_count).rev().map(|i| (&pdf, i, 0)).collect();
        let start = Instant::now();
        let written = e.write_page_plan(&plan(&order), &dir.join(&name), KEEP, &no_progress);
        let took = start.elapsed();
        let out = match written {
            Ok(out) => out,
            Err(err) => {
                println!("{name}: refused, {err}");
                if err.code() != "restricted" {
                    failures.push(name);
                }
                continue;
            }
        };
        let out_size = std::fs::metadata(&out).unwrap().len();
        let copy = block_on(e.open(out)).unwrap();
        let mut worst = 0.0f64;
        for (i, (_, source, _)) in order.iter().enumerate().take(60) {
            let got = block_on(e.render_page(&copy.doc_id, i as u32, 1.0)).unwrap();
            let want = block_on(e.render_page(&pdf.doc_id, *source, 1.0)).unwrap();
            let load = |p: &Path| image::open(p).unwrap().into_rgb8();
            worst = worst.max(difference(&load(&got.path), &load(&want.path)));
        }
        println!(
            "{name}: {} pages, {size} -> {out_size} bytes, {took:?}, worst difference {worst:.3}",
            pdf.page_count
        );
        if worst > 0.05 {
            failures.push(name);
        }
        block_on(e.close(&copy.doc_id)).unwrap();
        block_on(e.close(&pdf.doc_id)).unwrap();
    }
    std::fs::remove_dir_all(dir).unwrap();
    assert!(failures.is_empty(), "failed: {failures:?}");
}
