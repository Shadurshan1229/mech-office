//! Writes workbooks: Excel files, drafts, CSV, and pages for a PDF.

use std::io::{Cursor, Write};

use ironcalc::export::save_xlsx_to_writer;
use serde::Deserialize;

use super::book::{Book, Cells, Kind, Look, Range, Shown};
use super::import::refused;
use crate::engine::error::EngineError;
use crate::print::{Content, Sheet};

/// Paper is no place for more, and the web view would need minutes.
const MAX_PRINT_CELLS: i64 = 300_000;
/// 96 pixels are 72 points.
const PX: f64 = 96.0 / 72.0;

pub fn write_all(w: &mut dyn Write, bytes: &[u8]) -> Result<(), EngineError> {
    w.write_all(bytes)
        .map_err(|e| EngineError::Write(e.to_string()))
}

pub fn xlsx(book: &Book) -> Result<Vec<u8>, EngineError> {
    let bytes = save_xlsx_to_writer(book.model(), Cursor::new(Vec::new()))
        .map_err(|e| EngineError::Write(e.to_string()))?
        .into_inner();
    if bytes.starts_with(b"PK") {
        Ok(bytes)
    } else {
        Err(EngineError::CheckFailed)
    }
}

/// Only this version of the app reads it, and it is much faster than an Excel file.
pub fn draft(book: &Book) -> Vec<u8> {
    book.model().to_bytes()
}

/// What the cells show, so that dates and amounts look the same.
pub fn csv(book: &Book, sheet: u32, w: &mut dyn Write) -> Result<(), EngineError> {
    let (rows, columns) = book.used(sheet)?;
    // Excel reads letters beyond English ones wrongly without this mark.
    write_all(w, "\u{feff}".as_bytes())?;
    let mut writer = csv::Writer::from_writer(w);
    let mut record = Vec::with_capacity(columns as usize);
    for row in 1..=rows {
        record.clear();
        for column in 1..=columns {
            let text = book.model().get_formatted_cell_value(sheet, row, column);
            record.push(text.map_err(refused)?);
        }
        writer
            .write_record(&record)
            .map_err(|e| EngineError::Write(e.to_string()))?;
    }
    writer
        .flush()
        .map_err(|e| EngineError::Write(e.to_string()))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Layout {
    /// None is all sheets.
    sheet: Option<u32>,
    letter: bool,
    landscape: bool,
    /// Makes wide sheets smaller until all columns are on the page.
    fit: bool,
    /// Lines between the cells.
    lines: bool,
}

impl Layout {
    pub fn paper(&self) -> Sheet {
        let (short, long) = if self.letter {
            (612.0, 792.0)
        } else {
            (595.28, 841.89)
        };
        let (width, height) = if self.landscape {
            (long, short)
        } else {
            (short, long)
        };
        Sheet {
            width,
            height,
            margin: 36.0,
        }
    }
}

fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\n' => out.push_str("<br>"),
            c => out.push(c),
        }
    }
    out
}

/// The hidden page sets these one by one, because the CSP blocks style attributes (print.ts).
fn css(look: &Look, kind: Kind) -> String {
    let mut css = String::new();
    let mut add = |name: &str, value: &str| css.push_str(&format!("{name}:{value};"));
    if look.bold {
        add("font-weight", "700");
    }
    if look.italic {
        add("font-style", "italic");
    }
    match (look.underline, look.strike) {
        (true, true) => add("text-decoration", "underline line-through"),
        (true, false) => add("text-decoration", "underline"),
        (false, true) => add("text-decoration", "line-through"),
        _ => {}
    }
    if let Some(size) = look.size {
        add("font-size", &format!("{}px", f64::from(size) * 12.0 / 11.0));
    }
    // Colours come from the engine as #RRGGBB, but the file has the first word on them.
    let safe = |c: &str| c.bytes().all(|b| b.is_ascii_hexdigit() || b == b'#');
    if let Some(color) = look.color.as_deref().filter(|c| safe(c)) {
        add("color", color);
    }
    if let Some(fill) = look.fill.as_deref().filter(|c| safe(c)) {
        add("background", fill);
    }
    match (look.align, kind) {
        (Some(align), _) => add("text-align", align),
        (None, Kind::Number) => add("text-align", "right"),
        (None, Kind::Other) => add("text-align", "center"),
        _ => {}
    }
    if let Some(upright) = look.upright {
        add(
            "vertical-align",
            if upright == "top" { "top" } else { "middle" },
        );
    }
    if look.wrap {
        add("white-space", "normal");
    }
    for (side, line) in ["top", "right", "bottom", "left"]
        .iter()
        .zip(look.borders.iter().flatten())
    {
        if let Some(line) = line {
            let color = if safe(&line.2) && !line.2.is_empty() {
                line.2.as_str()
            } else {
                "black"
            };
            add(
                &format!("border-{side}"),
                &format!("{}px {} {color}", line.0, line.1),
            );
        }
    }
    css
}

/// Columns that go next to each other on one page.
fn page_columns(widths: &[(i32, f64)], room: f64, fit: bool) -> Vec<Vec<(i32, f64)>> {
    if fit {
        return vec![widths.to_vec()];
    }
    let mut pages: Vec<Vec<(i32, f64)>> = Vec::new();
    let mut used = 0.0;
    for &(column, width) in widths {
        let width = width.min(room);
        if pages.is_empty() || used + width > room {
            pages.push(Vec::new());
            used = 0.0;
        }
        used += width;
        if let Some(page) = pages.last_mut() {
            page.push((column, width));
        }
    }
    pages
}

pub fn print(book: &Book, title: String, layout: &Layout) -> Result<Content, EngineError> {
    let sheets: Vec<u32> = match layout.sheet {
        Some(sheet) => vec![sheet],
        None => (0..book.model().workbook.worksheets.len() as u32)
            .filter(|s| book.is_shown(*s))
            .collect(),
    };
    let mut total = 0;
    let mut html = String::new();
    for &sheet in &sheets {
        let (rows, columns) = book.used(sheet)?;
        if rows == 0 {
            continue;
        }
        total += i64::from(rows) * i64::from(columns);
        if total > MAX_PRINT_CELLS {
            return Err(refused(
                "This is too much to print: more than 300,000 cells. Export it as CSV, or print one smaller sheet.",
            ));
        }
        let range = Range {
            sheet,
            row: 1,
            column: 1,
            height: rows,
            width: columns,
        };
        let cells = book.read(range)?;
        sheet_html(
            book,
            sheet,
            &cells,
            columns,
            layout,
            sheets.len() > 1,
            &mut html,
        )?;
    }
    if html.is_empty() {
        return Err(refused("There is nothing to print: the sheet is empty."));
    }
    Ok(Content {
        title,
        html,
        look: Some("grid".into()),
    })
}

fn sheet_html(
    book: &Book,
    index: u32,
    cells: &Cells,
    columns: i32,
    layout: &Layout,
    heading: bool,
    html: &mut String,
) -> Result<(), EngineError> {
    let sheet = book.sheet(index)?;
    let paper = layout.paper();
    let room = (paper.width - 2.0 * paper.margin) * PX - 2.0;
    let mut widths = Vec::new();
    for column in 1..=columns {
        // Hidden ones stay out.
        if !sheet.is_column_hidden(column).map_err(refused)? {
            widths.push((column, sheet.get_column_width(column).map_err(refused)?));
        }
    }
    let shown: Vec<(i32, &Vec<Shown>)> = cells
        .rows
        .iter()
        .enumerate()
        .map(|(i, row)| (i as i32 + 1, row))
        .filter(|(row, _)| !sheet.is_row_hidden(*row).unwrap_or(false))
        .collect();
    let covered = |row: i32, column: i32| {
        sheet
            .merged_cell_containing(row, column)
            .is_some_and(|m| (m.row, m.column) != (row, column))
    };
    for page in page_columns(&widths, room, layout.fit) {
        let width: f64 = page.iter().map(|(_, w)| w).sum();
        let scale = (room / width).min(1.0);
        html.push_str("<section class=\"grid-print\">");
        if heading {
            html.push_str(&format!("<h1>{}</h1>", escape(&sheet.name)));
        }
        html.push_str(&format!(
            "<table class=\"{}\" data-style=\"width:{width:.1}px;zoom:{scale:.4}\"><colgroup>",
            if layout.lines { "lines" } else { "" },
        ));
        for (_, w) in &page {
            html.push_str(&format!("<col data-style=\"width:{w:.1}px\">"));
        }
        html.push_str("</colgroup>");
        // Frozen rows are the heading of the list, and come back on every page.
        let head = shown
            .iter()
            .take_while(|(row, _)| *row <= sheet.frozen_rows.min(5))
            .count();
        for (part, rows) in [("thead", &shown[..head]), ("tbody", &shown[head..])] {
            if rows.is_empty() {
                continue;
            }
            html.push_str(&format!("<{part}>"));
            for (row, filled) in rows {
                html.push_str("<tr>");
                for (at_column, (column, own)) in page.iter().enumerate() {
                    if covered(*row, *column) {
                        continue;
                    }
                    html.push_str("<td");
                    if let Some(m) = sheet.merged_cell_containing(*row, *column) {
                        let last = page.last().map_or(0, |p| p.0);
                        let across = m.last_column().min(last) - column + 1;
                        html.push_str(&format!(" colspan=\"{across}\" rowspan=\"{}\"", m.height));
                    }
                    let cell = filled
                        .binary_search_by_key(column, |c| c.0)
                        .ok()
                        .map(|at| &filled[at]);
                    if let Some(Shown(_, text, look, kind)) = cell {
                        let css = css(&cells.looks[*look], *kind);
                        if !css.is_empty() {
                            html.push_str(&format!(" data-style=\"{css}\""));
                        }
                        if *kind == Kind::Number {
                            html.push_str(" class=\"number\"");
                        }
                        // Long text goes on over the empty cells after it, and past the last one.
                        let look = &cells.looks[*look];
                        let long = text.chars().count() as f64 * 6.0 + 14.0 > *own;
                        let runs = *kind == Kind::Text
                            && !look.wrap
                            && !text.contains('\n')
                            && look.align.is_none_or(|a| a == "left")
                            && sheet.merged_cell_containing(*row, *column).is_none();
                        if long && runs {
                            let free = |c: i32| {
                                !covered(*row, c)
                                    && filled
                                        .binary_search_by_key(&c, |f| f.0)
                                        .map_or(true, |i| filled[i].1.is_empty())
                            };
                            let after = &page[at_column + 1..];
                            let empty = after.iter().take_while(|(c, _)| free(*c)).count();
                            let mut space = own + after[..empty].iter().map(|p| p.1).sum::<f64>();
                            if empty == after.len() {
                                space += (room / scale - width).max(0.0);
                            }
                            html.push_str(&format!(
                                "><span class=\"over\" data-style=\"width:{:.1}px\">{}</span></td>",
                                space - 14.0,
                                escape(text)
                            ));
                        } else {
                            html.push_str(&format!(">{}</td>", escape(text)));
                        }
                    } else {
                        html.push_str("></td>");
                    }
                }
                html.push_str("</tr>");
            }
            html.push_str(&format!("</{part}>"));
        }
        html.push_str("</table></section>");
    }
    Ok(())
}
