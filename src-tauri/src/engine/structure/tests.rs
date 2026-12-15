use std::path::Path;

use super::*;

const ALL: PlanOptions = PlanOptions {
    keep_bookmarks: true,
    keep_links: true,
    bookmark_per_file: false,
    normalize_a4: false,
    keep_attachments: true,
};

fn source(name: &str) -> Source {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures")
        .join(name);
    let title = name.trim_end_matches(".pdf").to_owned();
    Source::new(title, Document::load(path).unwrap()).unwrap()
}

fn pages(list: &[(usize, u32, i32)]) -> Vec<PlannedPage> {
    list.iter()
        .map(|&(source, index, rotation)| PlannedPage {
            source,
            index,
            rotation,
        })
        .collect()
}

/// Builds, saves and reloads, so the tests see what a reader of the file would see.
fn make(sources: &[Source], plan: &[PlannedPage], options: PlanOptions) -> Document {
    let mut doc = build(sources, plan, options, |_| Ok(())).unwrap();
    let mut bytes = Vec::new();
    save(&mut doc, &mut bytes).unwrap();
    let doc = Document::load_mem(&bytes).unwrap();
    // Every reference must lead somewhere.
    for object in doc.objects.values() {
        assert_no_dangling(&doc, object);
    }
    doc
}

fn assert_no_dangling(doc: &Document, o: &Object) {
    match o {
        Object::Reference(id) => assert!(doc.has_object(*id), "dangling reference {id:?}"),
        Object::Array(a) => a.iter().for_each(|v| assert_no_dangling(doc, v)),
        Object::Dictionary(d) => d.iter().for_each(|(_, v)| assert_no_dangling(doc, v)),
        Object::Stream(s) => s.dict.iter().for_each(|(_, v)| assert_no_dangling(doc, v)),
        _ => {}
    }
}

fn page(doc: &Document, n: u32) -> &Dictionary {
    doc.get_dictionary(doc.get_pages()[&n]).unwrap()
}

/// The text drawn on a page, which names the page it came from.
fn label(doc: &Document, n: u32) -> String {
    let content = String::from_utf8(doc.get_page_content(doc.get_pages()[&n])).unwrap();
    let start = content.find("(Page ").unwrap() + 1;
    content[start..].split(')').next().unwrap().to_owned()
}

fn annots(doc: &Document, n: u32) -> Vec<Dictionary> {
    doc.get_page_annotations(doc.get_pages()[&n])
        .unwrap()
        .into_iter()
        .cloned()
        .collect()
}

/// (depth, title, 1-based target page)
fn bookmarks(doc: &Document) -> Vec<(usize, String, Option<u32>)> {
    fn walk(
        doc: &Document,
        d: &Dictionary,
        depth: usize,
        out: &mut Vec<(usize, String, Option<u32>)>,
    ) {
        let mut next = d.get(b"First").ok().and_then(|o| o.as_reference().ok());
        while let Some(id) = next {
            let item = doc.get_dictionary(id).unwrap();
            let title =
                String::from_utf8_lossy(item.get(b"Title").unwrap().as_str().unwrap()).into_owned();
            let target = item
                .get(b"Dest")
                .ok()
                .and_then(|dest| target_page(doc, dest));
            out.push((depth, title, target));
            walk(doc, item, depth + 1, out);
            next = item.get(b"Next").ok().and_then(|o| o.as_reference().ok());
        }
    }
    let mut out = Vec::new();
    if let Ok(root) = doc.catalog().unwrap().get_deref(b"Outlines", doc) {
        walk(doc, root.as_dict().unwrap(), 0, &mut out);
    }
    out
}

fn target_page(doc: &Document, dest: &Object) -> Option<u32> {
    let id = dest.as_array().ok()?.first()?.as_reference().ok()?;
    doc.get_pages()
        .into_iter()
        .find(|(_, p)| *p == id)
        .map(|(n, _)| n)
}

fn field_names(doc: &Document) -> Vec<String> {
    let Ok(form) = doc.catalog().unwrap().get_deref(b"AcroForm", doc) else {
        return Vec::new();
    };
    let fields = form.as_dict().unwrap().get_deref(b"Fields", doc).unwrap();
    fields
        .as_array()
        .unwrap()
        .iter()
        .map(|f| {
            let f = doc.get_dictionary(f.as_reference().unwrap()).unwrap();
            String::from_utf8_lossy(f.get(b"T").unwrap().as_str().unwrap()).into_owned()
        })
        .collect()
}

#[test]
fn keeps_order_and_adds_rotation() {
    let sources = [source("text-12p.pdf"), source("mixed-sizes.pdf")];
    let plan = pages(&[(0, 11, 0), (1, 2, 90), (0, 0, 270), (0, 0, 0)]);
    let doc = make(&sources, &plan, ALL);
    let got: Vec<_> = (1..=4)
        .map(|n| {
            (
                label(&doc, n),
                page(&doc, n).get(b"Rotate").unwrap().as_i64().unwrap(),
            )
        })
        .collect();
    let want = [
        ("Page 12", 0),
        ("Page 3", 180),
        ("Page 1", 270),
        ("Page 1", 0),
    ];
    assert_eq!(got, want.map(|(l, r)| (l.to_owned(), r)));
}

#[test]
fn inherited_page_attributes_survive() {
    let doc = make(&[source("forms.pdf")], &pages(&[(0, 0, 0), (0, 3, 0)]), ALL);
    assert_eq!(page(&doc, 1).get(b"Rotate").unwrap().as_i64().unwrap(), 90);
    assert_eq!(page(&doc, 2).get(b"Rotate").unwrap().as_i64().unwrap(), 0);
    for n in 1..=2 {
        assert!(page(&doc, n).has(b"MediaBox"));
        let resources = page(&doc, n).get_deref(b"Resources", &doc).unwrap();
        assert!(resources.as_dict().unwrap().has(b"Font"));
    }
}

#[test]
fn bookmarks_and_links_follow_their_pages() {
    let sources = [source("forms.pdf")];
    // Order 4, 1, 3. Page 2 is left out.
    let doc = make(&sources, &pages(&[(0, 3, 0), (0, 0, 0), (0, 2, 0)]), ALL);
    let t = |s: &str| s.to_owned();
    assert_eq!(
        bookmarks(&doc),
        [
            (0, t("One"), Some(2)),
            (1, t("Three"), Some(3)),
            (0, t("Four"), Some(1))
        ]
    );
    let links = annots(&doc, 2);
    assert_eq!(links.len(), 2);
    assert_eq!(target_page(&doc, links[0].get(b"Dest").unwrap()), Some(1));
    assert!(links[1].has(b"A"), "the web link is kept");
    assert_eq!(
        target_page(&doc, annots(&doc, 3)[0].get(b"Dest").unwrap()),
        Some(3)
    );

    // A link and a bookmark to a missing page go away; a parent bookmark stays for its child.
    let doc = make(&sources, &pages(&[(0, 0, 0)]), ALL);
    assert_eq!(bookmarks(&doc), [(0, t("One"), Some(1))]);
    assert_eq!(annots(&doc, 1).len(), 1);
    let doc = make(&sources, &pages(&[(0, 2, 0)]), ALL);
    assert_eq!(
        bookmarks(&doc),
        [(0, t("One"), None), (1, t("Three"), Some(1))]
    );

    let none = PlanOptions::default();
    let doc = make(&sources, &pages(&[(0, 0, 0)]), none);
    assert_eq!((bookmarks(&doc).len(), annots(&doc, 1).len()), (0, 0));
}

#[test]
fn a_bookmark_per_file_holds_that_files_bookmarks() {
    let sources = [source("text-12p.pdf"), source("forms.pdf")];
    let options = PlanOptions {
        bookmark_per_file: true,
        ..ALL
    };
    let doc = make(
        &sources,
        &pages(&[(0, 0, 0), (0, 1, 0), (1, 0, 0), (1, 3, 0)]),
        options,
    );
    let t = |s: &str| s.to_owned();
    assert_eq!(
        bookmarks(&doc),
        [
            (0, t("text-12p"), Some(1)),
            (0, t("forms"), Some(3)),
            (1, t("One"), Some(3)),
            (1, t("Four"), Some(4)),
        ]
    );
}

#[test]
fn form_fields_survive_merge_duplicate_and_delete() {
    let all = pages(&[(0, 0, 0), (0, 1, 0), (0, 2, 0), (0, 3, 0)]);
    let doc = make(&[source("forms.pdf")], &all, ALL);
    assert_eq!(field_names(&doc), ["name", "total"]);

    // The same names from two files must not share one value.
    let sources = [source("forms.pdf"), source("forms.pdf")];
    let doc = make(&sources, &pages(&[(0, 1, 0), (1, 1, 0)]), ALL);
    assert_eq!(field_names(&doc), ["name", "name_2"]);

    // A duplicated page gets its own copy of the field.
    let doc = make(&sources[..1], &pages(&[(0, 1, 0), (0, 1, 0)]), ALL);
    assert_eq!(field_names(&doc).len(), 2);
    assert_eq!((annots(&doc, 1).len(), annots(&doc, 2).len()), (1, 1));

    // Pages without fields leave no form behind.
    let doc = make(&sources[..1], &pages(&[(0, 0, 0)]), ALL);
    assert!(field_names(&doc).is_empty());
}

#[test]
fn deleted_pages_are_really_gone() {
    let doc = make(&[source("forms.pdf")], &pages(&[(0, 0, 0)]), ALL);
    for object in doc.objects.values() {
        if let Object::Stream(s) = object {
            let content = s.get_plain_content().unwrap_or_default();
            let text = String::from_utf8_lossy(&content);
            for other in ["(Page 2)", "(Page 3)", "(Page 4)"] {
                assert!(!text.contains(other), "{other} is still in the file");
            }
        }
        assert!(
            !matches!(object, Object::Dictionary(d) if d.has(b"V")),
            "a form value is still in the file"
        );
    }
}

#[test]
fn attachments_are_kept_only_when_asked() {
    let count = |doc: &Document| {
        doc.objects
            .values()
            .filter(|o| matches!(o, Object::Stream(s) if s.dict.has_type(b"EmbeddedFile")))
            .count()
    };
    let sources = [source("forms.pdf"), source("forms.pdf")];
    let plan = pages(&[(0, 0, 0), (1, 0, 0)]);
    assert_eq!(count(&make(&sources, &plan, ALL)), 2);
    assert_eq!(count(&make(&sources, &plan, PlanOptions::default())), 0);
}

#[test]
fn normalises_to_a4_and_moves_links_along() {
    let options = PlanOptions {
        normalize_a4: true,
        ..ALL
    };
    let plan = pages(&[(0, 0, 0), (0, 1, 0), (0, 3, 0)]);
    let doc = make(&[source("mixed-sizes.pdf")], &plan, options);
    let size = |n| {
        let b = page(&doc, n).get(b"MediaBox").unwrap().as_array().unwrap();
        (
            b[2].as_float().unwrap().round(),
            b[3].as_float().unwrap().round(),
        )
    };
    assert_eq!(
        (size(1), size(2), size(3)),
        ((595.0, 842.0), (842.0, 595.0), (595.0, 842.0))
    );
    // The 300 x 300 page is scaled to the full width and centred.
    let fit = Fit {
        from: [0.0, 0.0, 300.0, 300.0],
        scale: 2.0,
        dx: 0.0,
        dy: 100.0,
        size: (600.0, 800.0),
    };
    let mut dest = vec![
        NULL.clone(),
        "XYZ".into(),
        10.into(),
        20.into(),
        NULL.clone(),
    ];
    fit.dest(&mut dest);
    assert_eq!(
        (number(&dest[2]), number(&dest[3])),
        (Some(20.0), Some(140.0))
    );
    let mut short = vec![NULL.clone()];
    fit.dest(&mut short);
}

#[test]
fn own_output_can_be_processed_again() {
    let first = make(&[source("forms.pdf")], &pages(&[(0, 2, 0), (0, 1, 0)]), ALL);
    let again = Source::new("again".into(), first).unwrap();
    let doc = make(&[again], &pages(&[(0, 1, 0), (0, 0, 0)]), ALL);
    assert_eq!(
        (label(&doc, 1), label(&doc, 2)),
        ("Page 2".into(), "Page 3".into())
    );
    assert_eq!(field_names(&doc).len(), 2);
}

#[test]
fn bad_plans_fail_cleanly() {
    let sources = [source("mixed-sizes.pdf")];
    let code = |plan: &[PlannedPage]| build(&sources, plan, ALL, |_| Ok(())).unwrap_err().code();
    assert_eq!(code(&[]), "empty_plan");
    assert_eq!(code(&pages(&[(0, 4, 0)])), "page_out_of_range");
    let cancelled = build(&sources, &pages(&[(0, 0, 0)]), ALL, |_| {
        Err(EngineError::Cancelled)
    });
    assert_eq!(cancelled.unwrap_err().code(), "cancelled");
}
