//! Opens files as workbooks. Excel files keep their formulas and looks. The other kinds come in
//! as values, because nothing here can write them back.

use std::fs::{self, File};
use std::io::{BufReader, Read};
use std::path::Path;

use calamine::{Data, Reader, SheetType, SheetVisible, open_workbook_auto};
use ironcalc::base::expressions::utils::{is_valid_column_number, is_valid_row};
use ironcalc::base::types::SheetState;
use ironcalc::base::{Model, UserModel};
use ironcalc::import::load_from_xlsx_bytes;

use super::check;
use crate::engine::error::EngineError;
use crate::sheets::{decode, delimiter, sheet_error};

/// Far more than Excel itself opens in comfort. Keeps a small file that unpacks to something huge
/// from filling the memory.
const MAX_UNPACKED: u64 = 2_000_000_000;
const MAX_CSV_BYTES: u64 = 200_000_000;
/// A compound file: with the ending .xlsx it means that the file has a password.
const OLD_OFFICE: &[u8] = &[0xD0, 0xCF, 0x11, 0xE0];

type Workbook = UserModel<'static>;

pub fn refused(reason: impl Into<String>) -> EngineError {
    EngineError::Refused(reason.into())
}

fn new_model() -> Result<Model<'static>, EngineError> {
    Model::new_empty("Workbook", "en", "UTC", "en").map_err(refused)
}

pub fn blank() -> Result<Workbook, EngineError> {
    Ok(UserModel::from_model(new_model()?))
}

/// Unsaved work is kept in the form of the calculation engine, which writes and reads fastest.
pub fn draft(path: &Path) -> Result<Workbook, EngineError> {
    let bytes = fs::read(path).map_err(EngineError::from_file_io)?;
    let mut model = Model::from_bytes(&bytes, "en").map_err(|_| EngineError::SheetDamaged)?;
    model.evaluate();
    Ok(UserModel::from_model(model))
}

/// True beside the workbook: only values came in.
pub fn open(path: &Path) -> Result<(Workbook, bool), EngineError> {
    let extension = path
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    // Says clearly when the file is missing or locked, before a reader gives its own reason.
    let size = File::open(path)
        .and_then(|f| f.metadata())
        .map_err(EngineError::from_file_io)?
        .len();
    match extension.as_str() {
        "csv" | "tsv" | "tab" => {
            if size > MAX_CSV_BYTES {
                return Err(EngineError::PreviewTooLarge);
            }
            let bytes = fs::read(path).map_err(EngineError::from_file_io)?;
            Ok((text(&decode(&bytes), extension != "csv")?, false))
        }
        "xlsx" | "xlsm" => match excel(path)? {
            Some(book) => Ok((book, false)),
            // Something in the file is too unusual. Its values are better than nothing.
            None => Ok((values(path)?, true)),
        },
        _ => Ok((values(path)?, true)),
    }
}

/// None if IronCalc cannot read it.
fn excel(path: &Path) -> Result<Option<Workbook>, EngineError> {
    let bytes = fs::read(path).map_err(EngineError::from_file_io)?;
    if bytes.starts_with(OLD_OFFICE) {
        return Err(EngineError::SheetPassword);
    }
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(&bytes))
        .map_err(|_| EngineError::SheetDamaged)?;
    let mut unpacked = 0;
    let mut has_sheet = false;
    for i in 0..zip.len() {
        let entry = zip.by_index_raw(i).map_err(|_| EngineError::SheetDamaged)?;
        unpacked += entry.size();
        has_sheet |= entry
            .name()
            .is_ok_and(|name| name.starts_with("xl/worksheets/"));
    }
    if unpacked > MAX_UNPACKED {
        return Err(EngineError::PreviewTooLarge);
    }
    if !has_sheet {
        return Err(EngineError::NoSheets);
    }
    let model = check::prepare(&bytes)
        .and_then(|bytes| load_from_xlsx_bytes(&bytes, "Workbook", "en", "UTC").ok())
        .and_then(|mut book| check::settle(&mut book).then_some(book))
        .and_then(|book| Model::from_workbook(book, "en").ok());
    let Some(mut model) = model else {
        return Ok(None);
    };
    model.evaluate();
    Ok(Some(UserModel::from_model(model)))
}

fn set_format(
    model: &mut Model<'static>,
    (sheet, row, column): (u32, i32, i32),
    format: &str,
    bold: bool,
) -> Result<(), EngineError> {
    let mut style = model
        .get_style_for_cell(sheet, row, column)
        .map_err(refused)?;
    style.num_fmt = format.into();
    style.font.b = bold;
    model
        .set_cell_style(sheet, row, column, &style)
        .map_err(refused)
}

/// Old Excel files, binary ones and OpenDocument.
fn values(path: &Path) -> Result<Workbook, EngineError> {
    let mut book = open_workbook_auto(path).map_err(sheet_error)?;
    let sheets: Vec<_> = book
        .sheets_metadata()
        .iter()
        .filter(|s| s.typ == SheetType::WorkSheet)
        .cloned()
        .collect();
    if sheets.is_empty() {
        return Err(EngineError::NoSheets);
    }
    let mut model = new_model()?;
    for (i, info) in sheets.iter().enumerate() {
        let sheet = i as u32;
        if i > 0 {
            model.new_sheet();
        }
        // A name that Excel would not take keeps the standard one.
        let _ = model.rename_sheet_by_index(sheet, &info.name);
        if info.visible != SheetVisible::Visible {
            let _ = model.set_sheet_state(sheet, SheetState::Hidden);
        }
        let cells = book.worksheet_range(&info.name).map_err(sheet_error)?;
        // Formats are extra: without them numbers are shown plain.
        let styles = book.worksheet_style(&info.name).ok();
        let (top, left) = cells.start().unwrap_or_default();
        for (r, c, value) in cells.used_cells() {
            let at = (r as u32 + top, c as u32 + left);
            let (row, column) = (at.0 as i32 + 1, at.1 as i32 + 1);
            if !is_valid_row(row) || !is_valid_column_number(column) {
                continue;
            }
            let style = styles.as_ref().and_then(|s| s.get(at));
            let bold = style
                .and_then(|s| s.font.as_ref())
                .is_some_and(|f| f.is_bold());
            let mut format = style
                .and_then(|s| s.number_format.as_ref())
                .map(|f| f.format_code.to_string())
                .filter(|code| !code.eq_ignore_ascii_case("general"));
            let set = match value {
                Data::Empty => continue,
                Data::Int(n) => model.update_cell_with_number(sheet, row, column, *n as f64),
                Data::Float(n) => model.update_cell_with_number(sheet, row, column, *n),
                Data::DateTime(d) => {
                    format.get_or_insert_with(|| "yyyy-mm-dd".into());
                    model.update_cell_with_number(sheet, row, column, d.as_f64())
                }
                Data::Bool(b) => model.update_cell_with_bool(sheet, row, column, *b),
                Data::String(s) | Data::DateTimeIso(s) | Data::DurationIso(s) => {
                    model.update_cell_with_text(sheet, row, column, s)
                }
                Data::Error(e) => model.update_cell_with_text(sheet, row, column, &e.to_string()),
            };
            set.map_err(refused)?;
            if bold || format.is_some() {
                let format = format.as_deref().unwrap_or("general");
                set_format(&mut model, (sheet, row, column), format, bold)?;
            }
        }
        fit_columns(&mut model, sheet)?;
    }
    model.evaluate();
    Ok(UserModel::from_model(model))
}

/// A number that comes out of the workbook exactly as it stood in the text file. Phone numbers,
/// "007" and anything that only looks like a date stay text.
fn plain_number(text: &str) -> Option<f64> {
    let digits = text.strip_prefix('-').unwrap_or(text);
    let (whole, part) = digits.split_once('.').unwrap_or((digits, "0"));
    let all_digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    let leading_zero = whole.len() > 1 && whole.starts_with('0');
    if !all_digits(whole) || !all_digits(part) || leading_zero || whole.len() + part.len() > 15 {
        return None;
    }
    text.parse().ok()
}

fn text(text: &str, tabs: bool) -> Result<Workbook, EngineError> {
    let mut model = new_model()?;
    let mut reader = csv::ReaderBuilder::new()
        .has_headers(false)
        .flexible(true)
        .delimiter(if tabs { b'\t' } else { delimiter(text) })
        .from_reader(text.as_bytes());
    for (r, record) in reader.records().filter_map(Result::ok).enumerate() {
        let row = r as i32 + 1;
        if !is_valid_row(row) {
            return Err(refused(
                "This file has more than 1,048,576 rows. A workbook cannot hold more.",
            ));
        }
        for (c, value) in record.iter().enumerate() {
            let column = c as i32 + 1;
            if value.is_empty() || !is_valid_column_number(column) {
                continue;
            }
            match plain_number(value) {
                Some(n) => model.update_cell_with_number(0, row, column, n),
                None => model.update_cell_with_text(0, row, column, value),
            }
            .map_err(refused)?;
        }
    }
    fit_columns(&mut model, 0)?;
    model.evaluate();
    Ok(UserModel::from_model(model))
}

/// Room for `chars` characters, in pixels.
pub fn column_width(chars: usize) -> f64 {
    (chars as f64 * 7.6 + 20.0).clamp(60.0, 420.0)
}

/// Longest text of a column in characters, from its first rows and a sample of the rest.
pub fn longest(model: &Model<'_>, sheet: u32, column: i32, last_row: i32) -> usize {
    const ROWS: i32 = 300;
    let step = ((last_row - ROWS) / ROWS).max(1) as usize;
    (1..=last_row.min(ROWS))
        .chain((ROWS + 1..=last_row).rev().step_by(step))
        .filter_map(|row| model.get_formatted_cell_value(sheet, row, column).ok())
        .map(|text| text.chars().take(60).count())
        .max()
        .unwrap_or(0)
}

fn fit_columns(model: &mut Model<'static>, sheet: u32) -> Result<(), EngineError> {
    let used = model
        .workbook
        .worksheet(sheet)
        .map_err(refused)?
        .dimension();
    for column in 1..=used.max_column.min(200) {
        let chars = longest(model, sheet, column, used.max_row);
        if chars > 0 {
            model
                .set_column_width(sheet, column, column_width(chars))
                .map_err(refused)?;
        }
    }
    Ok(())
}

/// What the file has and a saved copy would not: IronCalc reads past it without a word.
pub fn lost_contents(path: &Path) -> Vec<&'static str> {
    let Some(mut zip) = File::open(path)
        .ok()
        .and_then(|f| zip::ZipArchive::new(BufReader::new(f)).ok())
    else {
        return Vec::new();
    };
    let names: Vec<String> = zip
        .file_names()
        .filter_map(|name| Some(name.ok()?.into_owned()))
        .collect();
    let part = |start: &str| names.iter().any(|n| n.starts_with(start));
    let mut lost = Vec::new();
    let mut add = |found: bool, what: &'static str| {
        if found && !lost.contains(&what) {
            lost.push(what);
        }
    };
    add(part("xl/charts/") || part("xl/chartsheets/"), "charts");
    add(part("xl/media/"), "pictures");
    add(part("xl/pivotTables/"), "pivots");
    add(part("xl/vbaProject"), "macros");
    add(
        part("xl/comments") || part("xl/threadedComments"),
        "comments",
    );
    add(part("xl/tables/"), "tables");
    add(part("xl/slicers/") || part("xl/timelines/"), "slicers");
    add(part("xl/externalLinks/"), "links");
    for name in &names {
        let marks: &[(&[u8], &str)] = if name.starts_with("xl/drawings/drawing") {
            &[(b"<xdr:sp>", "shapes"), (b"<xdr:sp ", "shapes")]
        } else if name.starts_with("xl/worksheets/sheet") {
            &[
                (b"<dataValidation ", "validation"),
                (b"<autoFilter", "filters"),
                (b"<sheetProtection", "protection"),
                (b"sparklineGroup ", "sparklines"),
            ]
        } else {
            continue;
        };
        if let Ok(entry) = zip.by_name(name) {
            for (i, found) in holds(entry, marks).into_iter().enumerate() {
                add(found, marks[i].1);
            }
        }
    }
    lost
}

/// Which of the marks are in it. Reads in pieces: sheets can be hundreds of megabytes.
fn holds(mut from: impl Read, marks: &[(&[u8], &str)]) -> Vec<bool> {
    let keep = marks.iter().map(|m| m.0.len()).max().unwrap_or(1) - 1;
    let mut found = vec![false; marks.len()];
    let mut piece = vec![0; 256 * 1024];
    let mut filled = 0;
    while let Ok(read) = from.read(&mut piece[filled..]) {
        if read == 0 {
            break;
        }
        let end = filled + read;
        for (i, (mark, _)) in marks.iter().enumerate() {
            found[i] = found[i] || contains(&piece[..end], mark);
        }
        filled = keep.min(end);
        piece.copy_within(end - filled..end, 0);
    }
    found
}

fn contains(text: &[u8], mark: &[u8]) -> bool {
    let first = mark[0];
    let mut from = 0;
    while let Some(at) = text[from..].iter().position(|b| *b == first) {
        if text[from + at..].starts_with(mark) {
            return true;
        }
        from += at + 1;
    }
    false
}
