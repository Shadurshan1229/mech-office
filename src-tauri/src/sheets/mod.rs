//! Reads Excel, OpenDocument and CSV files for MECH Office Preview (ADR-014). Read only: nothing
//! here writes a file, runs a formula or a macro, or follows a link.

mod number_format;

use std::borrow::Cow;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use calamine::{
    Data, Range, Reader, SheetType, SheetVisible, Sheets, StyleRange, open_workbook_auto,
};
use csv::StringRecord;
use serde::Serialize;

use crate::engine::error::EngineError;

/// CSV files are kept in memory. Excel files are far smaller for the same content.
const MAX_CSV_BYTES: u64 = 500_000_000;
/// Rows looked at to choose column widths, at the start and again in the rest.
const WIDTH_ROWS: usize = 200;
/// Most rows sent to the window at once.
const MAX_ROWS: usize = 500;
const MAX_COLUMNS: usize = 200;

/// How a cell is shown: numbers stand right, headings are bold.
#[derive(Clone, Copy, Default)]
struct Look {
    number: bool,
    bold: bool,
}

/// `[text, flags]`: flag 1 is a number, 2 is bold.
#[derive(Serialize)]
pub struct CellText(String, u8);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TableInfo {
    sheets: Vec<String>,
    size_bytes: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetSize {
    rows: usize,
    columns: usize,
    /// Longest text per column in characters, from a sample of the rows.
    widths: Vec<usize>,
}

enum Content {
    Book {
        cells: Range<Data>,
        styles: Option<StyleRange>,
    },
    Text(Vec<StringRecord>),
}

pub struct Sheet {
    content: Content,
    rows: usize,
    columns: usize,
}

impl Sheet {
    fn cell(&self, row: usize, column: usize) -> (Cow<'_, str>, Look) {
        match &self.content {
            Content::Text(records) => {
                let text = records
                    .get(row)
                    .and_then(|r| r.get(column))
                    .unwrap_or_default();
                let number = text.trim().parse::<f64>().is_ok_and(f64::is_finite);
                (
                    Cow::Borrowed(text),
                    Look {
                        number,
                        bold: false,
                    },
                )
            }
            Content::Book { cells, styles } => {
                let at = (row as u32, column as u32);
                let value = cells.get_value(at).unwrap_or(&Data::Empty);
                if *value == Data::Empty {
                    return Default::default();
                }
                let style = styles.as_ref().and_then(|s| s.get(at));
                let code = style
                    .and_then(|s| s.number_format.as_ref())
                    .map_or("General", |f| f.format_code.as_str());
                let bold = style
                    .and_then(|s| s.font.as_ref())
                    .is_some_and(|f| f.is_bold());
                let number = matches!(value, Data::Int(_) | Data::Float(_) | Data::DateTime(_));
                (show(value, code), Look { number, bold })
            }
        }
    }

    fn size(&self) -> SheetSize {
        // The first rows, and as many spread over the rest: long lists get longer numbers.
        let rest = self.rows.saturating_sub(WIDTH_ROWS);
        let step = rest.div_ceil(WIDTH_ROWS).max(1);
        let sample =
            || (0..self.rows.min(WIDTH_ROWS)).chain((WIDTH_ROWS..self.rows).rev().step_by(step));
        let widths = (0..self.columns)
            .map(|column| {
                sample()
                    .map(|row| self.cell(row, column).0.chars().take(60).count())
                    .max()
                    .unwrap_or_default()
            })
            .collect();
        SheetSize {
            rows: self.rows,
            columns: self.columns,
            widths,
        }
    }

    fn read(&self, row: usize, rows: usize, column: usize, columns: usize) -> Vec<Vec<CellText>> {
        let last_row = self.rows.min(row.saturating_add(rows.min(MAX_ROWS)));
        let last_column = self
            .columns
            .min(column.saturating_add(columns.min(MAX_COLUMNS)));
        (row..last_row)
            .map(|r| {
                (column..last_column)
                    .map(|c| {
                        let (text, look) = self.cell(r, c);
                        CellText(
                            text.into_owned(),
                            u8::from(look.number) | u8::from(look.bold) << 1,
                        )
                    })
                    .collect()
            })
            .collect()
    }
}

fn show<'a>(value: &'a Data, code: &str) -> Cow<'a, str> {
    match value {
        Data::Empty => Cow::Borrowed(""),
        Data::String(s) => Cow::Borrowed(s),
        Data::Int(n) => Cow::Owned(number_format::number(*n as f64, code)),
        Data::Float(n) => Cow::Owned(number_format::number(*n, code)),
        Data::Bool(b) => Cow::Borrowed(if *b { "TRUE" } else { "FALSE" }),
        Data::DateTime(d) => {
            Cow::Owned(number_format::date(d.to_ymd_hms_milli(), d.as_f64(), code))
        }
        Data::DateTimeIso(s) => Cow::Owned(s.trim_end_matches("T00:00:00").replace('T', " ")),
        Data::DurationIso(s) => Cow::Borrowed(s),
        Data::Error(e) => Cow::Owned(e.to_string()),
    }
}

enum Source {
    Book(Box<Sheets<BufReader<File>>>),
    Text,
}

/// One open file. Sheets are read when they are first shown.
pub struct Table {
    source: Source,
    names: Vec<String>,
    size_bytes: u64,
    sheets: HashMap<usize, Arc<Sheet>>,
}

impl Table {
    pub fn open(path: &Path) -> Result<Self, EngineError> {
        let size_bytes = fs::metadata(path).map_err(EngineError::from_file_io)?.len();
        // Says clearly when the file is missing or locked, before a reader gives its own reason.
        File::open(path).map_err(EngineError::from_file_io)?;
        let extension = path
            .extension()
            .map(|e| e.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default();
        if matches!(extension.as_str(), "csv" | "tsv" | "tab") {
            if size_bytes > MAX_CSV_BYTES {
                return Err(EngineError::PreviewTooLarge);
            }
            let bytes = fs::read(path).map_err(EngineError::from_file_io)?;
            let sheet = text_sheet(&decode(&bytes), extension != "csv");
            return Ok(Self {
                source: Source::Text,
                names: vec!["Sheet 1".into()],
                size_bytes,
                sheets: HashMap::from([(0, Arc::new(sheet))]),
            });
        }
        let book = open_workbook_auto(path).map_err(sheet_error)?;
        let names: Vec<String> = book
            .sheets_metadata()
            .iter()
            .filter(|s| s.visible == SheetVisible::Visible && s.typ == SheetType::WorkSheet)
            .map(|s| s.name.clone())
            .collect();
        if names.is_empty() {
            return Err(EngineError::NoSheets);
        }
        Ok(Self {
            source: Source::Book(Box::new(book)),
            names,
            size_bytes,
            sheets: HashMap::new(),
        })
    }

    pub fn info(&self) -> TableInfo {
        TableInfo {
            sheets: self.names.clone(),
            size_bytes: self.size_bytes,
        }
    }

    fn sheet(&mut self, index: usize) -> Result<Arc<Sheet>, EngineError> {
        if let Some(sheet) = self.sheets.get(&index) {
            return Ok(Arc::clone(sheet));
        }
        let (Source::Book(book), Some(name)) = (&mut self.source, self.names.get(index)) else {
            return Err(EngineError::SheetDamaged);
        };
        let cells = book.worksheet_range(name).map_err(sheet_error)?;
        // Formats are extra: without them numbers are shown plain.
        let styles = book.worksheet_style(name).ok();
        let (rows, columns) = cells
            .end()
            .map_or((0, 0), |(r, c)| (r as usize + 1, c as usize + 1));
        let sheet = Arc::new(Sheet {
            content: Content::Book { cells, styles },
            rows,
            columns,
        });
        self.sheets.insert(index, Arc::clone(&sheet));
        Ok(sheet)
    }
}

pub fn sheet_error(e: calamine::Error) -> EngineError {
    if e.to_string().contains("password protected") {
        EngineError::SheetPassword
    } else {
        EngineError::SheetDamaged
    }
}

/// UTF-8 and UTF-16 as marked, then UTF-8 if it is valid, then the old Windows encoding.
pub fn decode(bytes: &[u8]) -> Cow<'_, str> {
    if let Some((encoding, _)) = encoding_rs::Encoding::for_bom(bytes) {
        return encoding.decode(bytes).0;
    }
    match std::str::from_utf8(bytes) {
        Ok(text) => Cow::Borrowed(text),
        Err(_) => encoding_rs::WINDOWS_1252.decode(bytes).0,
    }
}

/// The sign that splits the first lines most evenly.
pub fn delimiter(text: &str) -> u8 {
    let mut counts: Vec<[usize; 4]> = Vec::new();
    let mut current = [0; 4];
    let mut quoted = false;
    for byte in text.bytes().take(64 * 1024) {
        match byte {
            b'"' => quoted = !quoted,
            b'\n' if !quoted => {
                counts.push(std::mem::take(&mut current));
                if counts.len() == 10 {
                    break;
                }
            }
            _ if quoted => {}
            b',' => current[0] += 1,
            b';' => current[1] += 1,
            b'\t' => current[2] += 1,
            b'|' => current[3] += 1,
            _ => {}
        }
    }
    if counts.is_empty() {
        counts.push(current);
    }
    let best = (0..4).max_by_key(|i| {
        let least = counts.iter().map(|c| c[*i]).min().unwrap_or(0);
        let first = counts[0][*i];
        // On a tie the earlier sign wins.
        (least, first, 3 - i)
    });
    b",;\t|"[best.unwrap_or(0)]
}

fn text_sheet(text: &str, tabs: bool) -> Sheet {
    let records: Vec<StringRecord> = csv::ReaderBuilder::new()
        .has_headers(false)
        .flexible(true)
        .delimiter(if tabs { b'\t' } else { delimiter(text) })
        .from_reader(text.as_bytes())
        .records()
        .filter_map(Result::ok)
        .collect();
    Sheet {
        rows: records.len(),
        columns: records.iter().map(StringRecord::len).max().unwrap_or(0),
        content: Content::Text(records),
    }
}

/// The open spreadsheets, by the window that shows them.
#[derive(Default)]
pub struct Tables(Mutex<HashMap<String, Arc<Mutex<Table>>>>);

impl Tables {
    fn all(&self) -> MutexGuard<'_, HashMap<String, Arc<Mutex<Table>>>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn close(&self, window: &str) {
        self.all().remove(window);
    }

    /// Off the main thread: a large workbook takes seconds.
    pub async fn open(&self, window: String, path: PathBuf) -> Result<TableInfo, EngineError> {
        let table = background(move || Table::open(&path)).await?;
        let info = table.info();
        self.all().insert(window, Arc::new(Mutex::new(table)));
        Ok(info)
    }

    async fn with<T: Send + 'static>(
        &self,
        window: &str,
        index: usize,
        work: impl FnOnce(&Sheet) -> T + Send + 'static,
    ) -> Result<T, EngineError> {
        let table = self.all().get(window).cloned();
        let table = table.ok_or(EngineError::DocumentClosed)?;
        background(move || {
            let sheet = table
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .sheet(index)?;
            Ok(work(&sheet))
        })
        .await
    }

    pub async fn size(&self, window: &str, sheet: usize) -> Result<SheetSize, EngineError> {
        self.with(window, sheet, Sheet::size).await
    }

    pub async fn read(
        &self,
        window: &str,
        sheet: usize,
        (row, rows): (usize, usize),
        (column, columns): (usize, usize),
    ) -> Result<Vec<Vec<CellText>>, EngineError> {
        self.with(window, sheet, move |s| s.read(row, rows, column, columns))
            .await
    }
}

async fn background<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, EngineError> + Send + 'static,
) -> Result<T, EngineError> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .unwrap_or(Err(EngineError::SheetDamaged))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture(name: &str) -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures")
            .join(name)
    }

    fn texts(sheet: &Sheet) -> Vec<Vec<String>> {
        sheet
            .read(0, 100, 0, 100)
            .into_iter()
            .map(|row| row.into_iter().map(|c| c.0).collect())
            .collect()
    }

    #[test]
    fn reads_a_workbook_as_excel_shows_it() {
        let mut table = Table::open(&fixture("book.xlsx")).unwrap();
        assert_eq!(table.names, ["Sales", "Sparse"], "hidden sheets stay out");
        let sheet = table.sheet(0).unwrap();
        assert_eq!(
            texts(&sheet),
            [
                ["Item", "Price", "Share", "Date", "Ok"],
                ["Pens", "1,234.50", "25.6%", "16-Dec-26", "TRUE"],
                ["Paper & ink", "-7.00", "0.0%", "5-Jan-26", "FALSE"],
            ]
        );
        let first = sheet.read(0, 2, 0, 2);
        assert_eq!(first[0][0].1, 2, "the heading is bold");
        assert_eq!(first[1][1].1, 1, "the price is a number");

        let sparse = table.sheet(1).unwrap();
        assert_eq!((sparse.rows, sparse.columns), (4, 3), "counted from A1");
        assert_eq!(texts(&sparse)[3][2], "far");
    }

    #[test]
    fn csv_signs_and_encodings() {
        assert_eq!(delimiter("a,b,c\n1,2,3\n"), b',');
        assert_eq!(delimiter("a;b;c\n1,5;2,5;3,5\n"), b';');
        assert_eq!(delimiter("\"a,b,c,d\"|x\n\"1,2,3,4\"|y\n"), b'|');
        assert_eq!(delimiter("one column\n"), b',');
        assert_eq!(decode(b"caf\xe9"), "café");
        assert_eq!(decode(&[0xff, 0xfe, b'h', 0, b'i', 0]), "hi");
        assert_eq!(decode("\u{feff}a".as_bytes()), "a");

        let sheet = text_sheet("name,note\nA,\"two\nlines, one cell\"\nB\n", false);
        assert_eq!((sheet.rows, sheet.columns), (3, 2));
        assert_eq!(texts(&sheet)[1][1], "two\nlines, one cell");
        assert_eq!(texts(&sheet)[2], ["B", ""]);
        assert_eq!(text_sheet("", false).rows, 0);

        let long: String = (1..=5000).map(|n| format!("{n}\n")).collect();
        assert_eq!(
            text_sheet(&long, false).size().widths,
            [4],
            "later rows count too"
        );
    }

    #[test]
    fn broken_files_fail_clearly() {
        let code = |r: Result<Table, EngineError>| r.err().map(|e| e.code());
        assert_eq!(
            code(Table::open(&fixture("missing.xlsx"))),
            Some("not_found")
        );
        let folder = std::env::temp_dir().join(format!("mech-sheets-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        for name in ["fake.xlsx", "fake.xls", "fake.ods", "fake.xlsb"] {
            let path = folder.join(name);
            fs::write(&path, b"not a workbook").unwrap();
            assert_eq!(code(Table::open(&path)), Some("sheet_damaged"), "{name}");
        }
        fs::remove_dir_all(folder).unwrap();
    }
}
