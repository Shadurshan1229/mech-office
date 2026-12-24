use std::io::{Cursor, Read, Write};
use std::path::Path;

use super::book::Look;
use super::*;

struct Folder(PathBuf);

impl Folder {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("mech-grid-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }

    fn file(&self, name: &str, bytes: &[u8]) -> PathBuf {
        let path = self.0.join(name);
        std::fs::write(&path, bytes).unwrap();
        path
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn new_book() -> Book {
    Book::new(import::blank().unwrap())
}

fn opened(path: &Path) -> Book {
    Book::new(import::open(path).unwrap().0)
}

fn at(row: i32, column: i32) -> Place {
    Place {
        sheet: 0,
        row,
        column,
    }
}

fn range(row: i32, column: i32, height: i32, width: i32) -> Range {
    Range {
        sheet: 0,
        row,
        column,
        height,
        width,
    }
}

fn enter(book: &mut Book, row: i32, column: i32, text: &str) {
    book.edit(Edit::Input {
        cell: at(row, column),
        text: text.into(),
    })
    .unwrap();
}

fn fill(book: &mut Book, rows: &[&[&str]]) {
    for (r, row) in rows.iter().enumerate() {
        for (c, text) in row.iter().enumerate() {
            enter(book, r as i32 + 1, c as i32 + 1, text);
        }
    }
}

/// The text of a block, with "|" between the cells.
fn shown(book: &Book, range: Range) -> Vec<String> {
    let cells = book.cells(range).unwrap();
    cells
        .rows
        .iter()
        .map(|row| {
            (range.column..range.column + range.width)
                .map(|c| row.iter().find(|s| s.0 == c).map_or("", |s| s.1.as_str()))
                .collect::<Vec<_>>()
                .join("|")
        })
        .collect()
}

fn content(book: &Book, row: i32, column: i32) -> String {
    let picked = book.pick(at(row, column), range(row, column, 1, 1));
    serde_json::to_value(picked.unwrap()).unwrap()["content"]
        .as_str()
        .unwrap()
        .to_owned()
}

fn info(book: &Book) -> serde_json::Value {
    serde_json::to_value(book.info(0).unwrap()).unwrap()
}

fn look(book: &Book, row: i32, column: i32) -> Look {
    let style = book.model().get_style_for_cell(0, row, column).unwrap();
    book.look(&style)
}

fn list(book: &mut Book) {
    fill(
        book,
        &[
            &["Item", "Count", "Price", "Total"],
            &["Paper", "3", "10", "=B2*C2"],
            &["Ink", "1", "250.5", "=B3*C3"],
            &["Glue", "12", "5", "=B4*C4"],
            &["Total", "", "", "=SUM(D2:D4)"],
        ],
    );
}

#[test]
fn edits_calculate_save_and_open_again() {
    let folder = Folder::new();
    let mut book = new_book();
    list(&mut book);
    for (what, value) in [
        ("num_fmt", "\"LKR\" #,##0.00"),
        ("font.b", "true"),
        ("fill.color", "#FFEEAA"),
        ("alignment.horizontal", "center"),
    ] {
        book.edit(Edit::Look {
            range: range(5, 4, 1, 1),
            what: what.into(),
            value: value.into(),
        })
        .unwrap();
    }
    book.edit(Edit::Widths {
        sheet: 0,
        from: 2,
        to: 3,
        size: 140.0,
    })
    .unwrap();
    book.edit(Edit::Freeze {
        sheet: 0,
        rows: 1,
        columns: 1,
    })
    .unwrap();
    book.edit(Edit::Merge {
        range: range(7, 1, 2, 2),
    })
    .unwrap();
    book.edit(Edit::Borders {
        range: range(1, 1, 1, 4),
        lines: book::Lines::Bottom,
    })
    .unwrap();

    let first = folder.file("a.xlsx", &export::xlsx(&book).unwrap());
    let before = std::fs::read(&first).unwrap();
    let mut again = opened(&first);
    assert_eq!(content(&again, 5, 4), "=SUM(D2:D4)");
    assert_eq!(shown(&again, range(5, 4, 1, 1)), ["LKR 340.50"]);
    let l = look(&again, 5, 4);
    assert!(l.bold && l.align == Some("center"));
    assert_eq!(l.fill.as_deref(), Some("#FFEEAA"));
    let i = info(&again);
    assert_eq!(
        (&i["frozenRows"], &i["frozenColumns"]),
        (&json(1), &json(1))
    );
    assert_eq!(i["merges"], serde_json::json!([[7, 1, 2, 2]]));
    assert!(
        i["widths"]
            .as_array()
            .unwrap()
            .iter()
            .any(|w| w[2] == json(140.0))
    );

    enter(&mut again, 2, 2, "4");
    assert_eq!(shown(&again, range(5, 4, 1, 1)), ["LKR 350.50"]);
    let copy = office::save(&first, None, |w| {
        export::write_all(w, &export::xlsx(&again)?)
    })
    .unwrap();
    assert_eq!(copy.path, folder.0.join("a (2).xlsx"));
    assert_eq!(std::fs::read(&first).unwrap(), before, "the original stays");
    assert_eq!(
        shown(&opened(&copy.path), range(5, 4, 1, 1)),
        ["LKR 350.50"]
    );

    let draft = folder.file("draft", &export::draft(&again));
    let draft = Book::new(import::draft(&draft).unwrap());
    assert_eq!(content(&draft, 5, 4), "=SUM(D2:D4)");
    assert_eq!(shown(&draft, range(5, 4, 1, 1)), ["LKR 350.50"]);
}

fn json(n: impl Into<serde_json::Value>) -> serde_json::Value {
    n.into()
}

#[test]
fn sorting_moves_whole_rows_and_can_be_undone() {
    let mut book = new_book();
    list(&mut book);
    enter(&mut book, 2, 1, "'007");
    book.edit(Edit::Look {
        range: range(4, 1, 1, 1),
        what: "font.b".into(),
        value: "true".into(),
    })
    .unwrap();
    let before = shown(&book, range(1, 1, 5, 4));
    // Rows 1 to 4: the heading stays where it is.
    book.edit(Edit::Sort {
        range: range(1, 1, 4, 4),
        column: 2,
        descending: true,
    })
    .unwrap();
    assert_eq!(
        shown(&book, range(1, 1, 5, 4)),
        [
            "Item|Count|Price|Total",
            "Glue|12|5|60",
            "007|3|10|30",
            "Ink|1|250.5|250.5",
            "Total|||340.5",
        ]
    );
    assert_eq!(content(&book, 2, 4), "=B2*C2", "formulas follow their row");
    assert_eq!(content(&book, 3, 1), "'007", "text stays text");
    assert!(look(&book, 2, 1).bold && !look(&book, 4, 1).bold);
    book.edit(Edit::Undo).unwrap();
    assert_eq!(shown(&book, range(1, 1, 5, 4)), before);
    assert!(look(&book, 4, 1).bold);
    book.edit(Edit::Redo).unwrap();
    assert_eq!(shown(&book, range(2, 1, 1, 1)), ["Glue"]);

    // A single cell stands for the list around it, and empty cells go last.
    let mut book = new_book();
    fill(&mut book, &[&["b", "1"], &["", "2"], &["a", "3"]]);
    book.edit(Edit::Sort {
        range: range(1, 1, 1, 1),
        column: 1,
        descending: false,
    })
    .unwrap();
    assert_eq!(shown(&book, range(1, 1, 3, 2)), ["a|3", "b|1", "|2"]);

    book.edit(Edit::Merge {
        range: range(1, 1, 1, 2),
    })
    .unwrap();
    let refused = book.edit(Edit::Sort {
        range: range(1, 1, 3, 2),
        column: 1,
        descending: false,
    });
    assert!(matches!(refused, Err(EngineError::Refused(_))));
}

#[test]
fn one_undo_for_each_change() {
    let mut book = new_book();
    enter(&mut book, 1, 1, "one\ntwo");
    enter(&mut book, 2, 1, "=1+1");
    assert!(look(&book, 1, 1).wrap, "line breaks need wrapping");
    book.edit(Edit::Undo).unwrap();
    assert_eq!(shown(&book, range(1, 1, 2, 1)), ["one\ntwo", ""]);
    book.edit(Edit::Undo).unwrap();
    assert_eq!(shown(&book, range(1, 1, 2, 1)), ["", ""]);
    assert_eq!(info(&book)["canUndo"], json(false));
    assert!(book.edit(Edit::Undo).is_err());
    book.edit(Edit::Redo).unwrap();
    book.edit(Edit::Redo).unwrap();
    assert_eq!(shown(&book, range(1, 1, 2, 1)), ["one\ntwo", "2"]);
    // Something new forgets what was undone.
    book.edit(Edit::Undo).unwrap();
    enter(&mut book, 3, 1, "x");
    assert_eq!(info(&book)["canRedo"], json(false));
    // Fixing the same thing twice in one change that fails leaves nothing behind.
    let bad = book.edit(Edit::RenameSheet {
        sheet: 0,
        name: "a/b".into(),
    });
    assert!(bad.is_err());
    book.edit(Edit::Undo).unwrap();
    assert_eq!(shown(&book, range(3, 1, 1, 1)), [""]);
}

#[test]
fn copy_paste_and_cut() {
    let mut book = new_book();
    list(&mut book);
    let clip = book.copy(range(2, 4, 1, 1), false, "a".into()).unwrap();
    assert_eq!(clip.text, "30");
    book.paste(range(7, 4, 2, 1), &clip).unwrap();
    assert_eq!(
        content(&book, 8, 4),
        "=B8*C8",
        "repeated over the selection"
    );
    book.edit(Edit::Undo).unwrap();
    assert_eq!(content(&book, 7, 4), "");

    let cut = book.copy(range(2, 1, 1, 4), true, "a".into()).unwrap();
    assert!(cut.is("Paper\t3\t10\t30\r\n"), "as Windows gives it back");
    book.paste(range(10, 1, 1, 1), &cut).unwrap();
    assert_eq!(shown(&book, range(2, 1, 1, 4)), ["|||"]);
    assert_eq!(content(&book, 10, 4), "=B10*C10");

    let info = book
        .paste_text(
            range(20, 1, 1, 1),
            "a\t\"two\nlines\"\t1,234.5\r\n\r\n=1+2\tsaid \"no\"\r\n",
        )
        .unwrap();
    assert_eq!(
        serde_json::to_value(info).unwrap()["select"]["height"],
        json(3)
    );
    assert_eq!(
        shown(&book, range(20, 1, 3, 3)),
        ["a|two\nlines|1,234.50", "||", "3|said \"no\"|"]
    );
    let text = book.copy(range(20, 1, 1, 2), false, "a".into()).unwrap();
    assert_eq!(text.text, "a\t\"two\nlines\"");
    assert!(book.paste_text(range(1, 1, 40_000, 1), "x").is_err());
    assert!(book.paste(range(1_048_576, 1, 1, 1), &clip).is_ok());
}

#[test]
fn rows_columns_sheets_and_filling() {
    let mut book = new_book();
    list(&mut book);
    book.edit(Edit::InsertRows {
        sheet: 0,
        at: 2,
        count: 2,
    })
    .unwrap();
    assert_eq!(content(&book, 7, 4), "=SUM(D4:D6)");
    book.edit(Edit::DeleteColumns {
        sheet: 0,
        at: 1,
        count: 1,
    })
    .unwrap();
    assert_eq!(content(&book, 4, 3), "=A4*B4");
    book.edit(Edit::Undo).unwrap();
    book.edit(Edit::Undo).unwrap();
    assert_eq!(content(&book, 5, 4), "=SUM(D2:D4)");

    fill(&mut book, &[&["1"], &["2"]]);
    book.edit(Edit::Fill {
        from: range(1, 1, 2, 1),
        to: range(1, 1, 5, 1),
    })
    .unwrap();
    assert_eq!(shown(&book, range(3, 1, 3, 1)), ["3", "4", "5"]);

    let only = book.edit(Edit::DeleteSheet { sheet: 0 });
    assert!(only.is_err(), "the last sheet stays");
    assert!(
        book.edit(Edit::HideSheet {
            sheet: 0,
            hidden: true
        })
        .is_err()
    );
    let new = serde_json::to_value(book.edit(Edit::AddSheet).unwrap()).unwrap();
    assert_eq!(new["sheet"], json(1));
    book.edit(Edit::RenameSheet {
        sheet: 1,
        name: "Costs 2026".into(),
    })
    .unwrap();
    book.edit(Edit::Input {
        cell: Place {
            sheet: 1,
            row: 1,
            column: 1,
        },
        text: "=Sheet1!D5".into(),
    })
    .unwrap();
    book.edit(Edit::DuplicateSheet { sheet: 1 }).unwrap();
    book.edit(Edit::MoveSheet { sheet: 0, to: 2 }).unwrap();
    assert_eq!(info(&book)["sheets"][0]["name"], json("Costs 2026"));
    book.edit(Edit::DeleteSheet { sheet: 1 }).unwrap();
    book.edit(Edit::Undo).unwrap();
    assert_eq!(info(&book)["sheets"].as_array().unwrap().len(), 3);
    assert!(book.info(9).is_err());
    assert!(book.cells(range(0, 1, 5, 5)).is_err());
    assert!(book.cells(range(1, 1, i32::MAX, 5)).is_err());
}

#[test]
fn sums_edges_and_finding() {
    let mut book = new_book();
    list(&mut book);
    let picked = serde_json::to_value(book.pick(at(1, 1), range(1, 1, 1_048_576, 4)).unwrap());
    let picked = picked.unwrap();
    assert_eq!(picked["count"], json(18));
    assert_eq!(picked["numbers"], json(10));
    let down = book.edge(at(1, 1), book::Toward::Down).unwrap();
    assert_eq!((down.row, down.column), (5, 1));
    let hit = |from, back| {
        book.find("p", from, back)
            .unwrap()
            .map(|p| (p.row, p.column))
    };
    assert_eq!(hit(at(1, 1), false), Some((1, 3)));
    assert_eq!(hit(at(1, 3), false), Some((2, 1)));
    assert_eq!(hit(at(2, 1), false), Some((1, 3)), "round again");
    assert_eq!(hit(at(1, 3), true), Some((2, 1)));
    assert_eq!(book.find("nowhere", at(1, 1), false).unwrap(), None);
}

#[test]
fn csv_comes_in_as_it_is_and_goes_out_as_shown() {
    let folder = Folder::new();
    let source =
        "Name;Phone;Amount;Note\nK. Perera;0771234567;1500.5;=cmd()\n\"Two\nlines\";007;-3;1-2\n";
    let path = folder.file("list.csv", source.as_bytes());
    let mut book = opened(&path);
    assert_eq!(
        shown(&book, range(1, 1, 3, 4)),
        [
            "Name|Phone|Amount|Note",
            "K. Perera|0771234567|1500.5|=cmd()",
            "Two\nlines|007|-3|1-2",
        ]
    );
    assert_eq!(content(&book, 2, 4), "'=cmd()", "text is no formula");
    assert_eq!(content(&book, 3, 4), "'1-2", "and no date");
    enter(&mut book, 4, 3, "=SUM(C2:C3)");
    let mut out = Vec::new();
    export::csv(&book, 0, &mut out).unwrap();
    let text = String::from_utf8(out).unwrap();
    assert_eq!(text.lines().last(), Some(",,1497.5,"), "{text}");
    assert!(text.starts_with("\u{feff}Name,Phone"));
    assert!(import::lost_contents(&path).is_empty());
}

/// An Excel file with more parts than our own writer makes.
fn with_parts(book: &Book, parts: &[(&str, &str)]) -> Vec<u8> {
    let bytes = export::xlsx(book).unwrap();
    let mut from = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
    let mut to = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for i in 0..from.len() {
        to.raw_copy_file(from.by_index_raw(i).unwrap()).unwrap();
    }
    for (name, text) in parts {
        to.start_file(*name, zip::write::SimpleFileOptions::default())
            .unwrap();
        to.write_all(text.as_bytes()).unwrap();
    }
    to.finish().unwrap().into_inner()
}

#[test]
fn says_what_a_copy_will_not_have() {
    let folder = Folder::new();
    let mut book = new_book();
    list(&mut book);
    let plain = folder.file("plain.xlsx", &with_parts(&book, &[]));
    assert!(import::lost_contents(&plain).is_empty());
    let long = " ".repeat(300_000);
    let full = folder.file(
        "full.xlsx",
        &with_parts(
            &book,
            &[
                ("xl/charts/chart1.xml", ""),
                ("xl/media/image1.png", ""),
                ("xl/comments1.xml", ""),
                (
                    "xl/worksheets/sheet9.xml",
                    &format!("{long}<dataValidation type=\"list\"/>"),
                ),
            ],
        ),
    );
    assert_eq!(
        import::lost_contents(&full),
        ["charts", "pictures", "comments", "validation"]
    );
    assert_eq!(shown(&opened(&full), range(2, 1, 1, 1)), ["Paper"]);
}

#[test]
fn damaged_files_have_a_reason() {
    let folder = Folder::new();
    let reason = |name: &str, bytes: &[u8]| {
        import::open(&folder.file(name, bytes))
            .err()
            .map(|e| e.code())
    };
    assert_eq!(reason("a.xlsx", b"nothing"), Some("sheet_damaged"));
    assert_eq!(reason("b.xls", b"nothing"), Some("sheet_damaged"));
    assert_eq!(
        reason("c.xlsx", &[0xD0, 0xCF, 0x11, 0xE0, 0]),
        Some("sheet_password")
    );
    assert_eq!(reason("empty.csv", b""), None);
    let missing = import::open(&folder.0.join("no.xlsx")).err();
    assert!(matches!(missing, Some(EngineError::NotFound)));
}

/// A panic would close the app, so no broken file may cause one.
#[test]
fn broken_parts_never_panic() {
    let folder = Folder::new();
    let mut book = new_book();
    list(&mut book);
    enter(&mut book, 9, 1, "https://example.com");
    enter(&mut book, 9, 2, "=A2:A4");
    book.edit(Edit::Merge {
        range: range(11, 1, 2, 2),
    })
    .unwrap();
    book.edit(Edit::AddSheet).unwrap();
    let sheet = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    let bytes = with_parts(
        &book,
        &[
            (
                "xl/worksheets/_rels/sheet2.xml.rels",
                &format!(
                    "<Relationships><Relationship Id=\"rId1\" Type=\"{sheet}/table\" Target=\"../tables/table1.xml\"/><Relationship Id=\"rId2\" Type=\"{sheet}/comments\" Target=\"/xl/comments1.xml\"/></Relationships>"
                ),
            ),
            (
                "xl/tables/table1.xml",
                "<table id=\"1\" name=\"T\" displayName=\"T\" ref=\"A1:B3\"><tableColumns count=\"2\"><tableColumn id=\"1\" name=\"a\"/><tableColumn id=\"2\" name=\"b\"/></tableColumns></table>",
            ),
            (
                "xl/comments1.xml",
                "<comments><commentList><comment ref=\"A1\"><text><t/></text></comment></commentList></comments>",
            ),
        ],
    );
    let whole = folder.file("whole.xlsx", &bytes);
    assert!(!import::open(&whole).unwrap().1, "comments do not stop it");
    let mut parts = Vec::new();
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(&bytes)).unwrap();
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).unwrap();
        let mut text = Vec::new();
        std::io::Read::read_to_end(&mut entry, &mut text).unwrap();
        parts.push((entry.name().unwrap().into_owned(), text));
    }
    let mut seed = 7_u64;
    let mut random = |below: usize| {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (seed >> 33) as usize % below.max(1)
    };
    let mut panics = Vec::new();
    let rounds = std::env::var("GRID_ROUNDS").map_or(400, |n| n.parse().unwrap());
    for round in 0..rounds {
        let mut parts = parts.clone();
        let which = random(parts.len());
        let (name, text) = &mut parts[which];
        if text.is_empty() {
            continue;
        }
        match round % 4 {
            0 => text.truncate(random(text.len())),
            1 => {
                let from = random(text.len());
                let to = (from + random(40)).min(text.len());
                text.drain(from..to);
            }
            // Numbers that point nowhere.
            2 => {
                for b in text.iter_mut().filter(|b| b.is_ascii_digit()) {
                    if random(12) == 0 {
                        *b = b'9';
                    }
                }
            }
            _ => {
                let at = random(text.len());
                text[at] = b"<>\"&-0 A"[random(8)];
            }
        }
        let what = format!("{round} {name}");
        let mut to = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        for (name, text) in &parts {
            if !name.ends_with('/') {
                to.start_file(name.as_str(), zip::write::SimpleFileOptions::default())
                    .unwrap();
                to.write_all(text).unwrap();
            }
        }
        let path = folder.file("x.xlsx", &to.finish().unwrap().into_inner());
        let tried = std::panic::catch_unwind(|| {
            if let Ok((model, _)) = import::open(&path) {
                let book = Book::new(model);
                let _ = book.info(book.first_sheet());
                let _ = book.cells(range(1, 1, 50, 20));
                let _ = export::xlsx(&book);
            }
        });
        if tried.is_err() {
            panics.push(what);
        }
    }
    assert!(panics.is_empty(), "{panics:?}");
}

#[test]
fn pages_for_a_pdf() {
    let mut book = new_book();
    list(&mut book);
    enter(&mut book, 2, 1, "<script>&");
    let layout = |fit: bool| -> Layout {
        serde_json::from_value(serde_json::json!({
            "sheet": 0, "letter": false, "landscape": false, "fit": fit, "lines": true
        }))
        .unwrap()
    };
    book.edit(Edit::Widths {
        sheet: 0,
        from: 1,
        to: 4,
        size: 400.0,
    })
    .unwrap();
    let html = export::print(&book, "t".into(), &layout(true))
        .unwrap()
        .html;
    assert!(html.contains("&lt;script&gt;&amp;") && !html.contains("<script"));
    assert_eq!(html.matches("<table").count(), 1);
    let pages = export::print(&book, "t".into(), &layout(false))
        .unwrap()
        .html;
    assert_eq!(pages.matches("<table").count(), 4);
    assert!(export::print(&new_book(), "t".into(), &layout(true)).is_err());
}

/// `cargo test --release grid_speed -- --ignored --nocapture`
#[test]
#[ignore = "measures only"]
fn grid_speed() {
    let folder = Folder::new();
    let mut csv = String::from("Id,Name,City,Date,Count,Price,Rate,Note,A,B\n");
    for i in 0..100_000 {
        csv.push_str(&format!(
            "{i},Customer {i},Colombo,2026-01-{:02},{},{}.5,0.{},Text {},{i},{i}\n",
            i % 28 + 1,
            i % 97,
            i % 1000,
            i % 100,
            i % 500
        ));
    }
    let path = folder.file("big.csv", csv.as_bytes());
    let time = |what: &str, started: Instant| println!("{what}: {:?}", started.elapsed());
    let t = Instant::now();
    let mut book = opened(&path);
    time("open csv", t);
    let t = Instant::now();
    for (i, text) in ["=F1*E1", "=F2*E2"].iter().enumerate() {
        enter(&mut book, i as i32 + 1, 11, text);
    }
    time("two inputs", t);
    let t = Instant::now();
    book.edit(Edit::Fill {
        from: range(2, 11, 1, 1),
        to: range(2, 11, 100_000, 1),
    })
    .unwrap();
    time("fill 100k formulas", t);
    let t = Instant::now();
    enter(&mut book, 5, 5, "12");
    time("input with 100k formulas", t);
    let t = Instant::now();
    book.cells(range(50_001, 1, 100, 26)).unwrap();
    time("block of 100 x 26", t);
    let t = Instant::now();
    book.info(0).unwrap();
    time("info", t);
    let t = Instant::now();
    book.pick(at(1, 1), range(1, 1, 1_048_576, 11)).unwrap();
    time("sums of all", t);
    let t = Instant::now();
    book.edit(Edit::Sort {
        range: range(1, 1, 1, 1),
        column: 2,
        descending: true,
    })
    .unwrap();
    time("sort", t);
    let t = Instant::now();
    book.edit(Edit::Undo).unwrap();
    time("undo sort", t);
    let t = Instant::now();
    book.find("nowhere", at(1, 1), false).unwrap();
    time("find nothing", t);
    let t = Instant::now();
    let bytes = export::xlsx(&book).unwrap();
    time("write xlsx", t);
    println!("{} MB", bytes.len() / 1_000_000);
    let path = folder.file("big.xlsx", &bytes);
    let t = Instant::now();
    import::lost_contents(&path);
    time("look for lost contents", t);
    let t = Instant::now();
    opened(&path);
    time("open xlsx", t);
    let t = Instant::now();
    let draft = export::draft(&book);
    time("write draft", t);
    println!("{} MB", draft.len() / 1_000_000);
    let draft = folder.file("draft", &draft);
    let t = Instant::now();
    import::draft(&draft).unwrap();
    time("open draft", t);
}

#[test]
fn numbers_get_room_in_columns_of_standard_width() {
    let mut book = new_book();
    let width = |info: Info| {
        let info = serde_json::to_value(info).unwrap();
        info["widths"][0][2].as_f64().unwrap_or(90.0)
    };
    enter(&mut book, 1, 1, "123456789");
    assert_eq!(width(book.info(0).unwrap()), 90.0);
    let look = Edit::Look {
        range: range(1, 1, 1, 1),
        what: "num_fmt".into(),
        value: "\"LKR\" #,##0.00".into(),
    };
    assert!(width(book.edit(look).unwrap()) > 120.0);
    assert_eq!(width(book.edit(Edit::Undo).unwrap()), 90.0);
    enter(&mut book, 1, 1, "a long text that is no number");
    assert_eq!(width(book.info(0).unwrap()), 90.0);
}

#[test]
fn repeats_the_first_row_or_column() {
    let mut book = new_book();
    enter(&mut book, 1, 1, "Item 1");
    enter(&mut book, 1, 2, "5");
    enter(&mut book, 1, 3, "=B1*2");
    enter(&mut book, 3, 2, "7");
    let down = Edit::Repeat {
        range: range(1, 1, 4, 5),
        right: false,
    };
    book.edit(down).unwrap();
    assert_eq!(content(&book, 4, 1), "Item 1");
    assert_eq!(content(&book, 4, 3), "=B4*2");
    // Nothing beside the used columns.
    assert_eq!(content(&book, 1, 4), "");
    book.edit(Edit::Undo).unwrap();
    assert_eq!(content(&book, 3, 2), "7");
    let right = Edit::Repeat {
        range: range(1, 3, 1, 3),
        right: true,
    };
    book.edit(right).unwrap();
    assert_eq!(content(&book, 1, 5), "=D1*2");
}

#[test]
fn large_text_gets_a_higher_row() {
    let mut book = new_book();
    enter(&mut book, 1, 1, "Budget");
    enter(&mut book, 2, 1, "Item");
    let look = Edit::Look {
        range: range(1, 1, 1, 1),
        what: "font.size".into(),
        value: "20".into(),
    };
    let info = serde_json::to_value(book.edit(look).unwrap()).unwrap();
    assert_eq!(info["heights"].as_array().unwrap().len(), 1);
    assert!(info["heights"][0][2].as_f64().unwrap() > 34.0);
}

#[test]
fn wrapped_text_that_fits_keeps_its_row() {
    let mut book = new_book();
    enter(
        &mut book,
        1,
        1,
        "Prepared drawings and sent them for review",
    );
    let fit = Edit::FitColumns {
        sheet: 0,
        from: 1,
        to: 1,
    };
    book.edit(fit).unwrap();
    let wrap = |on: &str| Edit::Look {
        range: range(1, 1, 1, 1),
        what: "alignment.wrap_text".into(),
        value: on.into(),
    };
    let info = serde_json::to_value(book.edit(wrap("true")).unwrap()).unwrap();
    assert_eq!(info["heights"], serde_json::json!([]), "{info}");
}

#[test]
fn reads_yes_and_no_as_libreoffice_writes_them() {
    let mut book = new_book();
    enter(&mut book, 1, 1, "text");
    let wrap = Edit::Look {
        range: range(1, 1, 1, 1),
        what: "alignment.wrap_text".into(),
        value: "true".into(),
    };
    book.edit(wrap).unwrap();
    let bytes = export::xlsx(&book).unwrap();
    let mut from = zip::ZipArchive::new(Cursor::new(&bytes[..])).unwrap();
    let mut to = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let names: Vec<String> = from.file_names().map(|n| n.unwrap().into_owned()).collect();
    for name in names {
        let mut data = Vec::new();
        from.by_name(&name).unwrap().read_to_end(&mut data).unwrap();
        if let Ok(xml) = std::str::from_utf8(&data) {
            data = xml
                .replace("wrapText=\"1\"", "wrapText=\"true\"")
                .replace("<sheetView ", "<sheetView showGridLines=\"true\" ")
                .into_bytes();
        }
        to.start_file(name.as_str(), zip::write::SimpleFileOptions::default())
            .unwrap();
        to.write_all(&data).unwrap();
    }
    let again = check::prepare(&to.finish().unwrap().into_inner()).unwrap();
    let mut again = zip::ZipArchive::new(Cursor::new(&again[..])).unwrap();
    let mut read = |name: &str| {
        let mut xml = String::new();
        again
            .by_name(name)
            .unwrap()
            .read_to_string(&mut xml)
            .unwrap();
        xml
    };
    assert!(read("xl/worksheets/sheet1.xml").contains("showGridLines=\"1\""));
    assert!(read("xl/styles.xml").contains("wrapText=\"1\""));
}
