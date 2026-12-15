use std::io::Cursor;

use super::super::tests::{block_on, engine, fixture, no_progress, out_dir};
use super::*;

/// Four corners in four colours on a clear sheet, so a turned or mirrored picture is noticed.
fn picture() -> Vec<u8> {
    let image = RgbaImage::from_fn(300, 100, |x, y| {
        let color = match (x < 60, x >= 240, y < 40, y >= 60) {
            (true, _, true, _) => [200, 0, 0],
            (_, true, true, _) => [0, 160, 0],
            (true, _, _, true) => [0, 0, 200],
            (_, true, _, true) => [0, 0, 0],
            _ => return image::Rgba([255, 255, 255, 0]),
        };
        image::Rgba([color[0], color[1], color[2], 255])
    });
    let mut png = Vec::new();
    image
        .write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png)
        .unwrap();
    png
}

fn at(page: u32, rect: [f32; 4]) -> Stamp {
    Stamp {
        image: 0,
        page,
        rect,
    }
}

fn drawn(doc_id: &str, page: u32) -> RgbImage {
    let page = block_on(engine().render_page(doc_id, page, 1.0)).unwrap();
    image::open(page.path).unwrap().into_rgb8()
}

/// Every page shape in the fixture, including turned pages, flattened and not.
#[test]
fn stamps_land_upright_where_they_were_put() {
    let e = engine();
    let dir = out_dir();
    let source = block_on(e.open(fixture("mixed-sizes.pdf"))).unwrap();
    let before = std::fs::read(fixture("mixed-sizes.pdf")).unwrap();
    let stamps: Vec<Stamp> = (0..4).map(|p| at(p, [90.0, 150.0, 150.0, 50.0])).collect();
    for flatten in [true, false] {
        let out = e
            .stamp_images(
                &source.doc_id,
                &[picture()],
                &stamps,
                flatten,
                &dir.join("signed.pdf"),
                &no_progress,
            )
            .unwrap();
        let signed = block_on(e.open(out.clone())).unwrap();
        for p in 0..4 {
            let page = drawn(&signed.doc_id, p);
            for (x, y, want) in [
                (100, 160, [200, 0, 0]),
                (230, 160, [0, 160, 0]),
                (100, 190, [0, 0, 200]),
                (230, 190, [0, 0, 0]),
            ] {
                let got = page.get_pixel(x, y).0;
                let off = got
                    .iter()
                    .zip(want)
                    .any(|(g, w): (&u8, u8)| g.abs_diff(w) > 30);
                assert!(!off, "page {p}, flatten {flatten}: {got:?} at {x},{y}");
            }
        }
        // Flattened, there is nothing left to pick up. One picture serves all pages.
        let doc = Document::load(&out).unwrap();
        let annotations =
            |d: &Dictionary| d.get(b"Subtype").and_then(Object::as_name).ok() == Some(b"Stamp");
        let count = |test: &dyn Fn(&Dictionary) -> bool| {
            doc.objects
                .values()
                .filter(|o| match o {
                    Object::Dictionary(d) => test(d),
                    Object::Stream(s) => test(&s.dict),
                    _ => false,
                })
                .count()
        };
        assert_eq!(count(&annotations), if flatten { 0 } else { 4 });
        assert_eq!(count(&|d| d.has(b"SMask") && d.has(b"Width")), 1);
        block_on(e.close(&signed.doc_id)).unwrap();
    }
    assert_eq!(std::fs::read(fixture("mixed-sizes.pdf")).unwrap(), before);
    block_on(e.close(&source.doc_id)).unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

/// A page cut to a part of its sheet, whose content moves the origin and never puts it back.
#[test]
fn untidy_and_cropped_pages_do_not_move_the_stamp() {
    let e = engine();
    let dir = out_dir();
    let mut doc = Document::with_version("1.4");
    let tree = doc.new_object_id();
    let contents = [
        "q 2 0 0 2 50 50 cm 0.9 g 0 0 20 20 re f",
        "Q Q q 0.5 0 0 0.5 30 10 cm q 0.9 g 0 0 20 20 re f",
    ];
    let kids: Vec<Object> = contents
        .iter()
        .map(|c| {
            let content = doc.add_object(Stream::new(Dictionary::new(), c.as_bytes().to_vec()));
            doc.add_object(
                dictionary! { "Type" => "Page", "Parent" => tree, "Contents" => content },
            )
            .into()
        })
        .collect();
    let node = dictionary! {
        "Type" => "Pages", "Count" => 2, "Kids" => kids, "Rotate" => 270,
        "MediaBox" => vec![0.into(), 0.into(), 600.into(), 800.into()],
        "CropBox" => vec![100.into(), 200.into(), 500.into(), 700.into()],
    };
    doc.objects.insert(tree, node.into());
    let root = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => tree });
    doc.trailer.set("Root", root);
    let path = dir.join("untidy.pdf");
    doc.save(&path).unwrap();

    let source = block_on(e.open(path)).unwrap();
    assert_eq!(source.page_sizes, [[500.0, 400.0]; 2]);
    let stamps = [
        at(0, [300.0, 300.0, 150.0, 50.0]),
        at(1, [300.0, 300.0, 150.0, 50.0]),
    ];
    let out = e
        .stamp_images(
            &source.doc_id,
            &[picture()],
            &stamps,
            true,
            &dir.join("s.pdf"),
            &no_progress,
        )
        .unwrap();
    let signed = block_on(e.open(out)).unwrap();
    for p in 0..2 {
        let page = drawn(&signed.doc_id, p);
        assert!(
            page.get_pixel(310, 310)[0] > 170,
            "red is top left on page {p}"
        );
        assert!(
            page.get_pixel(310, 340)[2] > 170,
            "blue is bottom left on page {p}"
        );
        assert!(page.get_pixel(310, 310)[1] < 30);
    }
    for id in [source.doc_id, signed.doc_id] {
        block_on(e.close(&id)).unwrap();
    }
    std::fs::remove_dir_all(dir).unwrap();
}

/// A signature that is missing from the result, however thin, must not pass.
#[test]
fn the_check_notices_missing_ink() {
    let e = engine();
    let dir = out_dir();
    let source = block_on(e.open(fixture("text-12p.pdf"))).unwrap();
    let thin = RgbaImage::from_fn(1200, 400, |x, y| {
        let wave = 200.0 + 150.0 * (x as f32 / 60.0).sin();
        image::Rgba([
            26,
            39,
            68,
            if (y as f32 - wave).abs() < 4.0 {
                255
            } else {
                0
            },
        ])
    });
    let stamps = [at(3, [80.0, 700.0, 90.0, 30.0])];
    let check = |path: &Path| {
        e.check_stamped(
            path,
            &source.doc_id,
            &source.page_sizes,
            std::slice::from_ref(&thin),
            &stamps,
        )
    };
    assert!(matches!(
        check(&fixture("text-12p.pdf")),
        Err(EngineError::CheckFailed)
    ));

    let mut png = Vec::new();
    thin.write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png)
        .unwrap();
    let out = e
        .stamp_images(
            &source.doc_id,
            &[png],
            &stamps,
            true,
            &dir.join("s.pdf"),
            &no_progress,
        )
        .unwrap();
    check(&out).unwrap();
    block_on(e.close(&source.doc_id)).unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn text_and_forms_stay_and_bad_requests_write_nothing() {
    let e = engine();
    let dir = out_dir();
    let source = block_on(e.open(fixture("forms.pdf"))).unwrap();
    let target = dir.join("signed.pdf");
    let stamp = |stamps: &[Stamp], images: &[Vec<u8>]| {
        e.stamp_images(&source.doc_id, images, stamps, true, &target, &no_progress)
    };
    let good = at(0, [300.0, 600.0, 168.0, 56.0]);
    assert!(stamp(&[], &[picture()]).is_err());
    assert!(stamp(&[at(99, good.rect)], &[picture()]).is_err());
    assert!(stamp(&[at(0, [0.0, 0.0, f32::NAN, 5.0])], &[picture()]).is_err());
    assert!(stamp(&[good], &[b"not a picture".to_vec()]).is_err());
    assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);

    let out = stamp(&[good], &[picture()]).unwrap();
    let fields = |path: &Path| {
        let doc = Document::load(path).unwrap();
        doc.objects
            .values()
            .filter(|o| matches!(o, Object::Dictionary(d) if d.has(b"FT")))
            .count()
    };
    assert!(fields(&out) > 0);
    assert_eq!(fields(&out), fields(&fixture("forms.pdf")));
    block_on(e.close(&source.doc_id)).unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

/// Signs the last page of every PDF in a folder, as the app would.
#[test]
#[ignore = "needs a folder of PDFs in MECH_PDF_DIR"]
fn real_files_can_be_signed() {
    let e = engine();
    let dir = out_dir();
    let folder = std::env::var("MECH_PDF_DIR").expect("set MECH_PDF_DIR");
    let mut failed = Vec::new();
    let mut done = 0;
    for entry in std::fs::read_dir(folder).unwrap().flatten() {
        let path = entry.path();
        let Ok(pdf) = block_on(e.open(path.clone())) else {
            continue;
        };
        let last = pdf.page_count - 1;
        let [w, h] = pdf.page_sizes[last as usize];
        let rect = [w * 0.1, h * 0.8, w * 0.28, w * 0.28 / 3.0];
        for flatten in [true, false] {
            match e.stamp_images(
                &pdf.doc_id,
                &[picture()],
                &[at(last, rect)],
                flatten,
                &dir.join("s.pdf"),
                &no_progress,
            ) {
                Ok(_) => done += 1,
                Err(e) => failed.push(format!("{}: {e}", path.display())),
            }
        }
        block_on(e.close(&pdf.doc_id)).unwrap();
    }
    std::fs::remove_dir_all(dir).unwrap();
    println!("{done} signed");
    assert!(failed.is_empty(), "{failed:#?}");
}
