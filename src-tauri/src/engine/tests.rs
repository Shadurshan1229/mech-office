use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Instant;

use super::*;

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures")
        .join(name)
}

/// PDFium can only be loaded once per process, so all tests share one engine.
fn engine() -> &'static Engine {
    static ENGINE: OnceLock<Engine> = OnceLock::new();
    ENGINE.get_or_init(|| {
        let lib = Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/pdfium");
        Engine::start(&lib, &std::env::temp_dir().join("mech-office-tests"))
            .expect("engine starts (run: npm run setup:pdfium)")
    })
}

fn block_on<F: std::future::Future>(f: F) -> F::Output {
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
