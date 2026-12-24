//! One open workbook: what is in view, and every change to it. Rows and columns count from 1.

use std::collections::HashMap;
use std::collections::hash_map::Entry;

use ironcalc::base::cell::CellValue;
use ironcalc::base::expressions::types::Area;
use ironcalc::base::expressions::utils::{is_valid_column_number, is_valid_row};
use ironcalc::base::formatter::format::format_number;
use ironcalc::base::formatter::lexer::is_likely_date_number_format;
use ironcalc::base::locale::get_locale;
use ironcalc::base::types::{
    BorderItem, Cell, CellType, FormulaValue, SheetState, SpillValue, Style,
};
use ironcalc::base::worksheet::NavigationDirection;
use ironcalc::base::{BorderArea, ClipboardData, Model, UserModel};
use serde::{Deserialize, Serialize};
use serde_json::json;

use super::import::{column_width, longest, refused};
use crate::engine::error::EngineError;

pub const LAST_ROW: i32 = 1_048_576;
pub const LAST_COLUMN: i32 = 16_384;
/// Of a column that nobody gave a width, in the engine's pixels.
const STANDARD_WIDTH: f64 = 90.0;
/// Most cells that one paste, copy or sort takes.
const MAX_CELLS: i64 = 5_000_000;
/// Copies that one paste puts next to each other.
const MAX_TILES: i32 = 20_000;
/// Longer text is cut in the window. The formula bar shows all of it.
const MAX_TEXT: usize = 1000;
/// IronCalc draws rows a little lower than we do: 25 pixels are our 28.
const ROW_SCALE: f64 = 1.12;
/// Excel's own standard height varies a little with the font.
const STANDARD_HEIGHT: std::ops::RangeInclusive<f64> = 22.0..=25.5;
const LINE: f64 = 19.0;

type Result<T> = std::result::Result<T, EngineError>;

#[derive(Clone, Copy, Debug, PartialEq, Deserialize, Serialize)]
pub struct Place {
    pub sheet: u32,
    pub row: i32,
    pub column: i32,
}

#[derive(Clone, Copy, Debug, PartialEq, Deserialize, Serialize)]
pub struct Range {
    pub sheet: u32,
    pub row: i32,
    pub column: i32,
    pub height: i32,
    pub width: i32,
}

impl Range {
    fn last_row(&self) -> i32 {
        self.row + self.height - 1
    }

    fn last_column(&self) -> i32 {
        self.column + self.width - 1
    }

    fn cells(&self) -> i64 {
        i64::from(self.height) * i64::from(self.width)
    }

    /// Every range comes from the window, so it is checked before it reaches the engine.
    fn checked(self) -> Result<Self> {
        let sizes = 1..=LAST_ROW;
        let valid = sizes.contains(&self.height)
            && sizes.contains(&self.width)
            && is_valid_row(self.row)
            && is_valid_column_number(self.column)
            && is_valid_row(self.last_row())
            && is_valid_column_number(self.last_column());
        valid
            .then_some(self)
            .ok_or_else(|| refused("This goes past the end of the sheet."))
    }

    fn area(&self) -> Area {
        Area {
            sheet: self.sheet,
            row: self.row,
            column: self.column,
            width: self.width,
            height: self.height,
        }
    }

    fn rows(&self) -> std::ops::RangeInclusive<i32> {
        self.row..=self.last_row()
    }

    fn columns(&self) -> std::ops::RangeInclusive<i32> {
        self.column..=self.last_column()
    }
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Toward {
    Left,
    Right,
    Up,
    Down,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Lines {
    All,
    Outer,
    Top,
    Bottom,
    None,
}

/// Everything that changes a workbook, except pasting.
#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Edit {
    Input {
        cell: Place,
        text: String,
    },
    Clear {
        range: Range,
    },
    ClearLook {
        range: Range,
    },
    Look {
        range: Range,
        what: String,
        value: String,
    },
    Borders {
        range: Range,
        lines: Lines,
    },
    InsertRows {
        sheet: u32,
        at: i32,
        count: i32,
    },
    InsertColumns {
        sheet: u32,
        at: i32,
        count: i32,
    },
    DeleteRows {
        sheet: u32,
        at: i32,
        count: i32,
    },
    DeleteColumns {
        sheet: u32,
        at: i32,
        count: i32,
    },
    Widths {
        sheet: u32,
        from: i32,
        to: i32,
        size: f64,
    },
    Heights {
        sheet: u32,
        from: i32,
        to: i32,
        size: f64,
    },
    FitColumns {
        sheet: u32,
        from: i32,
        to: i32,
    },
    HideRows {
        sheet: u32,
        from: i32,
        to: i32,
        hidden: bool,
    },
    HideColumns {
        sheet: u32,
        from: i32,
        to: i32,
        hidden: bool,
    },
    Freeze {
        sheet: u32,
        rows: i32,
        columns: i32,
    },
    Merge {
        range: Range,
    },
    Unmerge {
        range: Range,
    },
    Fill {
        from: Range,
        to: Range,
    },
    /// The first row again in all others, or the first column. Unlike a fill, it never counts on.
    Repeat {
        range: Range,
        right: bool,
    },
    Sort {
        range: Range,
        column: i32,
        descending: bool,
    },
    AddSheet,
    RenameSheet {
        sheet: u32,
        name: String,
    },
    DeleteSheet {
        sheet: u32,
    },
    DuplicateSheet {
        sheet: u32,
    },
    MoveSheet {
        sheet: u32,
        to: u32,
    },
    HideSheet {
        sheet: u32,
        hidden: bool,
    },
    Undo,
    Redo,
}

/// The looks that the window may set.
const LOOKS: &[&str] = &[
    "font.b",
    "font.i",
    "font.u",
    "font.strike",
    "font.color",
    "font.size",
    "fill.color",
    "num_fmt",
    "alignment.horizontal",
    "alignment.vertical",
    "alignment.wrap_text",
];

#[derive(Serialize)]
pub struct Tab {
    name: String,
    hidden: bool,
    color: Option<String>,
}

/// The workbook around one of its sheets. Every change answers with it.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    sheets: Vec<Tab>,
    sheet: u32,
    /// The last ones with something in them. 0 in an empty sheet.
    rows: i32,
    columns: i32,
    /// `[first, last, pixels]` of those that are not standard. Hidden ones have none.
    widths: Vec<(i32, i32, f64)>,
    heights: Vec<(i32, i32, f64)>,
    frozen_rows: i32,
    frozen_columns: i32,
    /// `[row, column, height, width]`
    merges: Vec<[i32; 4]>,
    lines: bool,
    can_undo: bool,
    can_redo: bool,
    /// What the change was about.
    select: Option<Range>,
}

/// How cells look. Only what differs from the standard is sent.
#[derive(Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Look {
    #[serde(skip_serializing_if = "is_false")]
    pub bold: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub italic: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub underline: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub strike: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fill: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub align: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub upright: Option<&'static str>,
    #[serde(skip_serializing_if = "is_false")]
    pub wrap: bool,
    /// Top, right, bottom, left as `[width, style, colour]`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub borders: Option<[Option<Line>; 4]>,
}

#[derive(Serialize, PartialEq)]
pub struct Line(pub u8, pub &'static str, pub String);

fn is_false(b: &bool) -> bool {
    !b
}

#[derive(Clone, Copy, PartialEq, Serialize)]
#[serde(into = "u8")]
pub enum Kind {
    Text = 0,
    Number = 1,
    /// TRUE, FALSE and errors stand in the middle.
    Other = 2,
}

impl From<Kind> for u8 {
    fn from(kind: Kind) -> u8 {
        kind as u8
    }
}

/// `[column, text, index of the look, kind]`
#[derive(Serialize)]
pub struct Shown(pub i32, pub String, pub usize, pub Kind);

/// Cells that have a text or a look of their own.
#[derive(Serialize)]
pub struct Cells {
    pub looks: Vec<Look>,
    pub rows: Vec<Vec<Shown>>,
}

#[derive(Serialize)]
pub struct Picked {
    /// What the formula bar shows. Entering it again gives the same cell.
    content: String,
    look: Look,
    format: String,
    sum: f64,
    /// Cells with something in them, and those of them that are numbers.
    count: u64,
    numbers: u64,
}

/// Copied cells. `rows` holds them in the form that IronCalc pastes, one JSON text for each row.
pub struct Clip {
    pub book: String,
    pub cut: bool,
    pub text: String,
    range: Range,
    rows: Vec<String>,
}

fn same_lines(text: &str) -> impl Iterator<Item = &str> {
    text.trim_end_matches(['\r', '\n'])
        .split('\n')
        .map(|l| l.trim_end_matches('\r'))
}

impl Clip {
    /// Windows changes the line ends of a text on its way through the clipboard.
    pub fn is(&self, text: &str) -> bool {
        same_lines(&self.text).eq(same_lines(text))
    }
}

/// One thing the user did can be several steps of the engine.
struct Step {
    steps: usize,
    range: Option<Range>,
    sheet: u32,
}

pub struct Book {
    model: UserModel<'static>,
    undo: Vec<Step>,
    redo: Vec<Step>,
    /// Steps of the engine in the change that is being made.
    pending: usize,
    /// Length of the engine's list of changes when there are none.
    quiet: usize,
}

impl Book {
    pub fn new(mut model: UserModel<'static>) -> Self {
        model.flush_send_queue();
        let quiet = model.flush_send_queue().len();
        Self {
            model,
            undo: Vec::new(),
            redo: Vec::new(),
            pending: 0,
            quiet,
        }
    }

    pub fn model(&self) -> &Model<'_> {
        self.model.get_model()
    }

    pub fn sheet(&self, sheet: u32) -> Result<&ironcalc::base::types::Worksheet> {
        self.model()
            .workbook
            .worksheets
            .get(sheet as usize)
            .ok_or_else(|| refused("This sheet does not exist any more."))
    }

    fn sheet_count(&self) -> u32 {
        self.model().workbook.worksheets.len() as u32
    }

    pub fn is_shown(&self, sheet: u32) -> bool {
        self.sheet(sheet)
            .is_ok_and(|s| s.state == SheetState::Visible)
    }

    /// The first one that is not hidden.
    pub fn first_sheet(&self) -> u32 {
        self.near(0)
    }

    /// `sheet`, or the closest one that can be shown.
    fn near(&self, sheet: u32) -> u32 {
        let count = self.sheet_count();
        let at = sheet.min(count.saturating_sub(1));
        (0..=at)
            .rev()
            .chain(at..count)
            .find(|s| self.is_shown(*s))
            .unwrap_or(0)
    }

    /// The last row and column with something in them. 0 if there are none.
    pub fn used(&self, sheet: u32) -> Result<(i32, i32)> {
        let sheet = self.sheet(sheet)?;
        if sheet.sheet_data.is_empty() {
            return Ok((0, 0));
        }
        let used = sheet.dimension();
        Ok((used.max_row, used.max_column))
    }

    /// The part of a range that has anything in it.
    fn trimmed(&self, range: Range) -> Result<Option<Range>> {
        let range = range.checked()?;
        let (rows, columns) = self.used(range.sheet)?;
        let height = range.last_row().min(rows) - range.row + 1;
        let width = range.last_column().min(columns) - range.column + 1;
        Ok((height > 0 && width > 0).then_some(Range {
            height,
            width,
            ..range
        }))
    }

    pub fn info(&self, sheet: u32) -> Result<Info> {
        self.info_about(sheet, None)
    }

    fn info_about(&self, sheet: u32, select: Option<Range>) -> Result<Info> {
        let index = sheet;
        let sheet = self.sheet(index)?;
        let (rows, columns) = self.used(index)?;
        let mut widths = Vec::with_capacity(sheet.cols.len());
        for col in &sheet.cols {
            // A record can also be there for the look of the column alone.
            let width = if col.hidden {
                0.0
            } else {
                sheet.get_actual_column_width(col.min).map_err(refused)?
            };
            widths.push((col.min, col.max, width.round()));
        }
        let mut heights: Vec<(i32, i32, f64)> = Vec::new();
        for row in &sheet.rows {
            let height = if row.hidden {
                0.0
            } else {
                let height = sheet.row_height(row.r).map_err(refused)?;
                if STANDARD_HEIGHT.contains(&height) {
                    continue;
                }
                (height * ROW_SCALE).round()
            };
            match heights.last_mut() {
                Some(last) if last.1 + 1 == row.r && last.2 == height => last.1 = row.r,
                _ => heights.push((row.r, row.r, height)),
            }
        }
        heights.sort_by_key(|h| h.0);
        Ok(Info {
            sheets: self
                .model()
                .workbook
                .worksheets
                .iter()
                .map(|s| Tab {
                    name: s.name.clone(),
                    hidden: s.state != SheetState::Visible,
                    color: s
                        .color
                        .is_some()
                        .then(|| self.model.resolve_color(&s.color)),
                })
                .collect(),
            sheet: index,
            rows,
            columns,
            widths,
            heights,
            frozen_rows: sheet.frozen_rows,
            frozen_columns: sheet.frozen_columns,
            merges: sheet
                .merged_cells
                .iter()
                .map(|m| [m.row, m.column, m.height, m.width])
                .collect(),
            lines: sheet.show_grid_lines,
            can_undo: !self.undo.is_empty(),
            can_redo: !self.redo.is_empty(),
            select,
        })
    }

    pub fn look(&self, style: &Style) -> Look {
        let border = |item: &Option<BorderItem>| {
            let item = item.as_ref()?;
            use ironcalc::base::types::BorderStyle::*;
            let (width, style) = match item.style {
                Thin => (1, "solid"),
                Medium => (2, "solid"),
                Thick => (3, "solid"),
                Double => (3, "double"),
                Dotted => (1, "dotted"),
                SlantDashDot | MediumDashed | MediumDashDotDot | MediumDashDot => (2, "dashed"),
            };
            let color = if item.color.is_some() {
                self.model.resolve_color(&item.color)
            } else {
                String::new()
            };
            Some(Line(width, style, color))
        };
        let b = &style.border;
        let borders = [&b.top, &b.right, &b.bottom, &b.left].map(border);
        let color = Some(&style.font.color)
            .filter(|c| c.is_some())
            .map(|c| self.model.resolve_color(c))
            // Plain black is what everybody means by "no colour". In the dark theme it is light.
            .filter(|c| !c.eq_ignore_ascii_case("#000000"));
        let align = style.alignment.as_ref();
        use ironcalc::base::types::{HorizontalAlignment as H, VerticalAlignment as V};
        Look {
            bold: style.font.b,
            italic: style.font.i,
            underline: style.font.u,
            strike: style.font.strike,
            size: Some(style.font.sz).filter(|s| !(10..=13).contains(s)),
            color,
            fill: Some(&style.fill.color)
                .filter(|c| c.is_some())
                .map(|c| self.model.resolve_color(c)),
            align: align.and_then(|a| match a.horizontal {
                H::General | H::Fill => None,
                H::Left | H::Justify => Some("left"),
                H::Center | H::CenterContinuous | H::Distributed => Some("center"),
                H::Right => Some("right"),
            }),
            upright: align.and_then(|a| match a.vertical {
                V::Bottom => None,
                V::Top => Some("top"),
                V::Center | V::Distributed | V::Justify => Some("center"),
            }),
            wrap: align.is_some_and(|a| a.wrap_text),
            borders: borders.iter().any(Option::is_some).then_some(borders),
        }
    }

    pub fn cells(&self, range: Range) -> Result<Cells> {
        let range = range.checked()?;
        if range.cells() > 40_000 {
            return Err(refused("Too many cells at once."));
        }
        self.read(range)
    }

    pub fn read(&self, range: Range) -> Result<Cells> {
        let Range { sheet, .. } = range;
        let mut looks = vec![Look::default()];
        // Few looks for many cells, and neighbours are mostly alike.
        let mut known: Vec<(Style, usize)> = Vec::new();
        let mut rows = Vec::with_capacity(range.height as usize);
        for row in range.rows() {
            let mut shown = Vec::new();
            for column in range.columns() {
                let style = self
                    .model
                    .get_extended_cell_style(sheet, row, column)
                    .map_err(refused)?
                    .style;
                let look = match known.iter().position(|(s, _)| *s == style) {
                    Some(at) => {
                        let look = known[at].1;
                        if at > 0 {
                            known.swap(at, at - 1);
                        }
                        look
                    }
                    None => {
                        let look = self.look(&style);
                        let at = looks.iter().position(|l| *l == look).unwrap_or_else(|| {
                            looks.push(look);
                            looks.len() - 1
                        });
                        known.push((style, at));
                        at
                    }
                };
                let text = self
                    .model
                    .get_formatted_cell_value(sheet, row, column)
                    .map_err(refused)?;
                let empty = text.is_empty();
                if empty && looks[look].fill.is_none() && looks[look].borders.is_none() {
                    continue;
                }
                let kind = if empty {
                    Kind::Text
                } else {
                    self.kind(sheet, row, column)
                };
                let text = match text.char_indices().nth(MAX_TEXT) {
                    Some((end, _)) => text[..end].to_owned(),
                    None => text,
                };
                shown.push(Shown(column, text, look, kind));
            }
            rows.push(shown);
        }
        Ok(Cells { looks, rows })
    }

    fn kind(&self, sheet: u32, row: i32, column: i32) -> Kind {
        match self.model.get_cell_type(sheet, row, column) {
            Ok(CellType::Number) => Kind::Number,
            Ok(CellType::LogicalValue | CellType::ErrorValue) => Kind::Other,
            _ => Kind::Text,
        }
    }

    pub fn pick(&self, cell: Place, range: Range) -> Result<Picked> {
        let Place { sheet, row, column } = cell;
        range_of(cell).checked()?;
        let style = self
            .model
            .get_cell_style(sheet, row, column)
            .map_err(refused)?;
        let mut picked = Picked {
            content: self.content(cell)?,
            look: self.look(&style),
            format: style.num_fmt,
            sum: 0.0,
            count: 0,
            numbers: 0,
        };
        if let Some(range) = self.trimmed(range)? {
            let data = &self.sheet(sheet)?.sheet_data;
            for row in range.rows() {
                let cells = data.cells_in_row_between(row, range.column, range.last_column());
                for (_, cell) in cells {
                    if let Some(number) = number(&cell) {
                        picked.sum += number;
                        picked.numbers += 1;
                        picked.count += 1;
                    } else if !is_empty(&cell, self.model()) {
                        picked.count += 1;
                    }
                }
            }
        }
        Ok(picked)
    }

    /// The text that gives the same cell when somebody enters it.
    fn content(&self, Place { sheet, row, column }: Place) -> Result<String> {
        let Some(cell) = self.sheet(sheet)?.cell(row, column) else {
            return Ok(String::new());
        };
        let content = self
            .model
            .get_cell_content(sheet, row, column)
            .map_err(refused)?;
        match &*cell {
            Cell::NumberCell { v, .. } => {
                let style = self
                    .model()
                    .get_style_for_cell(sheet, row, column)
                    .map_err(refused)?;
                // The format of the cell may leave the year away.
                if is_likely_date_number_format(&style.num_fmt) && *v >= 1.0 && v.fract() == 0.0 {
                    let locale = get_locale("en").map_err(refused)?;
                    return Ok(format_number(*v, "yyyy-mm-dd", locale).text);
                }
                Ok(content)
            }
            Cell::SharedString { .. } if !content.starts_with('\'') && is_ambiguous(&content) => {
                Ok(format!("'{content}"))
            }
            _ => Ok(content),
        }
    }

    pub fn edge(&self, from: Place, toward: Toward) -> Result<Place> {
        let direction = match toward {
            Toward::Left => NavigationDirection::Left,
            Toward::Right => NavigationDirection::Right,
            Toward::Up => NavigationDirection::Up,
            Toward::Down => NavigationDirection::Down,
        };
        let (row, column) = self
            .sheet(from.sheet)?
            .navigate_to_edge_in_direction(from.row, from.column, direction)
            .map_err(refused)?;
        Ok(Place {
            row,
            column,
            ..from
        })
    }

    /// The next cell after `from` that shows this text, row by row, and round again.
    pub fn find(&self, text: &str, from: Place, back: bool) -> Result<Option<Place>> {
        let wanted = text.to_lowercase();
        if wanted.is_empty() {
            return Ok(None);
        }
        let data = &self.sheet(from.sheet)?.sheet_data;
        let mut rows = data.rows();
        rows.sort_unstable();
        let hit = |row: i32, column: i32| {
            self.model
                .get_formatted_cell_value(from.sheet, row, column)
                .is_ok_and(|shown| shown.to_lowercase().contains(&wanted))
        };
        let split = rows.partition_point(|r| *r < from.row);
        // The row of `from` comes first with the cells beyond it, and last with the others.
        let here = rows.get(split) == Some(&from.row);
        let after = &rows[split + usize::from(here)..];
        let before = &rows[..split];
        let own = here.then_some(from.row);
        let order: Vec<(i32, i32, i32)> = if back {
            own.map(|r| (r, 1, from.column - 1))
                .into_iter()
                .chain(before.iter().rev().map(|r| (*r, 1, LAST_COLUMN)))
                .chain(after.iter().rev().map(|r| (*r, 1, LAST_COLUMN)))
                .chain(own.map(|r| (r, from.column, LAST_COLUMN)))
                .collect()
        } else {
            own.map(|r| (r, from.column + 1, LAST_COLUMN))
                .into_iter()
                .chain(after.iter().map(|r| (*r, 1, LAST_COLUMN)))
                .chain(before.iter().map(|r| (*r, 1, LAST_COLUMN)))
                .chain(own.map(|r| (r, 1, from.column)))
                .collect()
        };
        for (row, first, last) in order {
            let mut columns: Vec<i32> = data
                .cells_in_row_between(row, first, last)
                .map(|(column, _)| column)
                .collect();
            if back {
                columns.reverse();
            }
            if let Some(column) = columns.into_iter().find(|c| hit(row, *c)) {
                return Ok(Some(Place {
                    row,
                    column,
                    ..from
                }));
            }
        }
        Ok(None)
    }

    /// One step of the engine, inside `act`.
    fn step(
        &mut self,
        work: impl FnOnce(&mut UserModel<'static>) -> std::result::Result<(), String>,
    ) -> Result<()> {
        let done = work(&mut self.model);
        // The engine says nothing about how many steps it keeps. Its list of changes for other
        // computers grows with each of them, and must be emptied anyway.
        self.pending += usize::from(self.model.flush_send_queue().len() > self.quiet);
        done.map_err(refused)
    }

    /// One change that can be undone. If a part of it fails, all of it is taken back.
    fn act(
        &mut self,
        sheet: u32,
        range: Option<Range>,
        calculate: bool,
        work: impl FnOnce(&mut Self) -> Result<()>,
    ) -> Result<()> {
        self.pending = 0;
        self.model.pause_evaluation();
        let done = work(self);
        let steps = std::mem::take(&mut self.pending);
        if done.is_err() {
            for _ in 0..steps {
                let _ = self.model.undo();
            }
            self.model.flush_send_queue();
        }
        self.model.resume_evaluation();
        if steps > 0 {
            // The engine has forgotten what could be done again.
            self.redo.clear();
            if calculate {
                self.model.evaluate();
            }
            if done.is_ok() {
                self.undo.push(Step {
                    steps,
                    range,
                    sheet,
                });
            }
        }
        done
    }

    /// Numbers that a change made too long get room, in columns that nobody gave a width.
    fn widen(&mut self, range: Range) -> Result<()> {
        let Some(range) = self.trimmed(range)? else {
            return Ok(());
        };
        if range.cells() > 20_000 {
            return Ok(());
        }
        let sheet = range.sheet;
        self.pending = 0;
        for column in range.columns() {
            let standard = self
                .model
                .get_column_width(sheet, column)
                .is_ok_and(|w| (w - STANDARD_WIDTH).abs() < 0.1);
            if !standard {
                continue;
            }
            let longest = range
                .rows()
                .filter(|row| self.kind(sheet, *row, column) == Kind::Number)
                .filter_map(|row| self.model.get_formatted_cell_value(sheet, row, column).ok())
                .map(|text| text.chars().count())
                .max()
                .unwrap_or(0);
            let width = column_width(longest);
            if width > STANDARD_WIDTH {
                self.step(|m| m.set_columns_width(sheet, column, column, width))?;
            }
        }
        // It belongs to the change that made them long.
        let steps = std::mem::take(&mut self.pending);
        if let Some(last) = self.undo.last_mut() {
            last.steps += steps;
        }
        Ok(())
    }

    fn travel(&mut self, back: bool) -> Result<Info> {
        let from = if back { &mut self.undo } else { &mut self.redo };
        let Some(step) = from.pop() else {
            return Err(refused(if back {
                "There is nothing to undo."
            } else {
                "There is nothing to do again."
            }));
        };
        self.model.pause_evaluation();
        let mut done = Ok(());
        for _ in 0..step.steps {
            let one = if back {
                self.model.undo()
            } else {
                self.model.redo()
            };
            done = done.and(one);
        }
        self.model.flush_send_queue();
        self.model.resume_evaluation();
        self.model.evaluate();
        let sheet = self.near(step.sheet);
        let range = step.range.filter(|r| r.sheet == sheet);
        let to = if back { &mut self.redo } else { &mut self.undo };
        to.push(step);
        done.map_err(refused)?;
        self.info_about(sheet, range)
    }

    pub fn edit(&mut self, edit: Edit) -> Result<Info> {
        match edit {
            Edit::Undo => self.travel(true),
            Edit::Redo => self.travel(false),
            Edit::Input { cell, text } => {
                let at = range_of(cell).checked()?;
                self.act(cell.sheet, Some(at), true, |b| b.input(cell, &text))?;
                self.widen(at)?;
                self.info(cell.sheet)
            }
            Edit::Clear { range } => {
                if let Some(used) = self.trimmed(range)? {
                    self.act(range.sheet, Some(range), true, |b| {
                        b.step(|m| m.range_clear_contents(&used.area()))
                    })?;
                }
                self.info(range.sheet)
            }
            Edit::ClearLook { range } => {
                let range = range.checked()?;
                self.act(range.sheet, Some(range), false, |b| {
                    b.step(|m| m.range_clear_formatting(&range.area()))
                })?;
                self.info(range.sheet)
            }
            Edit::Look { range, what, value } => {
                let range = self.styled(range)?;
                if !LOOKS.contains(&what.as_str()) {
                    return Err(refused("This look is not known."));
                }
                // A percentage or a date can change what a formula gives.
                self.act(range.sheet, Some(range), what == "num_fmt", |b| {
                    b.step(|m| m.update_range_style(&range.area(), &what, &value))?;
                    if what == "font.size" || (what == "alignment.wrap_text" && value == "true") {
                        b.make_room(range)?;
                    }
                    Ok(())
                })?;
                if what == "num_fmt" {
                    self.widen(range)?;
                }
                self.info(range.sheet)
            }
            Edit::Borders { range, lines } => {
                let range = self.styled(range)?;
                self.act(range.sheet, Some(range), false, |b| b.borders(range, lines))?;
                self.info(range.sheet)
            }
            Edit::InsertRows { sheet, at, count } => {
                let range = whole_rows(sheet, at, count).checked()?;
                self.act(sheet, Some(range), true, |b| {
                    b.step(|m| m.insert_rows(sheet, at, count))
                })?;
                self.info_about(sheet, Some(range))
            }
            Edit::InsertColumns { sheet, at, count } => {
                let range = whole_columns(sheet, at, count).checked()?;
                self.act(sheet, Some(range), true, |b| {
                    b.step(|m| m.insert_columns(sheet, at, count))
                })?;
                self.info_about(sheet, Some(range))
            }
            Edit::DeleteRows { sheet, at, count } => {
                let range = whole_rows(sheet, at, count).checked()?;
                self.act(sheet, Some(range), true, |b| {
                    b.step(|m| m.delete_rows(sheet, at, count))
                })?;
                self.info(sheet)
            }
            Edit::DeleteColumns { sheet, at, count } => {
                let range = whole_columns(sheet, at, count).checked()?;
                self.act(sheet, Some(range), true, |b| {
                    b.step(|m| m.delete_columns(sheet, at, count))
                })?;
                self.info(sheet)
            }
            Edit::Widths {
                sheet,
                from,
                to,
                size,
            } => {
                whole_columns(sheet, from, to - from + 1).checked()?;
                let size = size.clamp(12.0, 1200.0);
                self.act(sheet, None, false, |b| {
                    b.step(|m| m.set_columns_width(sheet, from, to, size))
                })?;
                self.info(sheet)
            }
            Edit::Heights {
                sheet,
                from,
                to,
                size,
            } => {
                let used = self.used(sheet)?.0.max(from);
                whole_rows(sheet, from, to - from + 1).checked()?;
                // All rows of the sheet would become a million records.
                let to = if to == LAST_ROW { used } else { to };
                let size = size.clamp(12.0, 600.0) / ROW_SCALE;
                self.act(sheet, None, false, |b| {
                    b.step(|m| m.set_rows_height(sheet, from, to, size))
                })?;
                self.info(sheet)
            }
            Edit::FitColumns { sheet, from, to } => {
                whole_columns(sheet, from, to - from + 1).checked()?;
                let (rows, columns) = self.used(sheet)?;
                self.act(sheet, None, false, |b| {
                    for column in from..=to.min(columns) {
                        let width = column_width(longest(b.model(), sheet, column, rows));
                        b.step(|m| m.set_columns_width(sheet, column, column, width))?;
                    }
                    Ok(())
                })?;
                self.info(sheet)
            }
            Edit::HideRows {
                sheet,
                from,
                to,
                hidden,
            } => {
                whole_rows(sheet, from, to - from + 1).checked()?;
                if hidden && to - from + 1 > 100_000 {
                    return Err(refused("These are too many rows to hide at once."));
                }
                let to = to.min(from.saturating_add(100_000));
                self.act(sheet, None, false, |b| {
                    b.step(|m| m.set_rows_hidden(sheet, from, to, hidden))
                })?;
                self.info(sheet)
            }
            Edit::HideColumns {
                sheet,
                from,
                to,
                hidden,
            } => {
                whole_columns(sheet, from, to - from + 1).checked()?;
                self.act(sheet, None, false, |b| {
                    b.step(|m| m.set_columns_hidden(sheet, from, to, hidden))
                })?;
                self.info(sheet)
            }
            Edit::Freeze {
                sheet,
                rows,
                columns,
            } => {
                if !(0..=200).contains(&rows) || !(0..=50).contains(&columns) {
                    return Err(refused("These are too many rows or columns to freeze."));
                }
                self.act(sheet, None, false, |b| {
                    b.step(|m| m.set_frozen_rows_count(sheet, rows))?;
                    b.step(|m| m.set_frozen_columns_count(sheet, columns))
                })?;
                self.info(sheet)
            }
            Edit::Merge { range } => {
                let range = range.checked()?;
                if range.cells() > 100_000 {
                    return Err(refused("These are too many cells to merge."));
                }
                // Only the first cell keeps what is in it, and the engine wants the others empty.
                let row = Range {
                    height: 1,
                    column: range.column + 1,
                    width: range.width - 1,
                    ..range
                };
                let rest = Range {
                    row: range.row + 1,
                    height: range.height - 1,
                    ..range
                };
                self.act(range.sheet, Some(range), true, |b| {
                    for part in [row, rest] {
                        if part.width > 0 && part.height > 0 {
                            b.step(|m| m.range_clear_contents(&part.area()))?;
                        }
                    }
                    b.step(|m| m.merge_cells(&range.area()))
                })?;
                self.info(range.sheet)
            }
            Edit::Unmerge { range } => {
                let range = range.checked()?;
                self.act(range.sheet, Some(range), true, |b| {
                    b.step(|m| m.unmerge_cells(&range.area()))
                })?;
                self.info(range.sheet)
            }
            Edit::Fill { from, to } => {
                let (from, to) = (from.checked()?, to.checked()?);
                self.act(from.sheet, Some(to), true, |b| b.fill(from, to))?;
                self.widen(to)?;
                self.info_about(from.sheet, Some(to))
            }
            Edit::Repeat { range, right } => {
                let Some(used) = self.trimmed(range)? else {
                    return self.info(range.sheet);
                };
                let mut to = range;
                if right || range.height == LAST_ROW {
                    to.height = used.height;
                }
                if !right || range.width == LAST_COLUMN {
                    to.width = used.width;
                }
                let from = if right {
                    Range { width: 1, ..to }
                } else {
                    Range { height: 1, ..to }
                };
                let clip = self.copy(from, false, String::new())?;
                self.paste(to, &clip)?;
                self.info_about(range.sheet, Some(range))
            }
            Edit::Sort {
                range,
                column,
                descending,
            } => {
                let sorted = self.sort(range, column, descending)?;
                self.info_about(range.sheet, Some(sorted))
            }
            Edit::AddSheet => {
                let new = self.sheet_count();
                self.act(new, None, true, |b| b.step(UserModel::new_sheet))?;
                self.info(new)
            }
            Edit::RenameSheet { sheet, name } => {
                let name = name.trim().to_owned();
                self.sheet(sheet)?;
                self.act(sheet, None, true, |b| {
                    b.step(|m| m.rename_sheet(sheet, &name)).map_err(|_| {
                        refused(
                            "This name does not work for a sheet. It must be new, have at most 31 characters and none of \\ / * ? : [ ]",
                        )
                    })
                })?;
                self.info(sheet)
            }
            Edit::DeleteSheet { sheet } => {
                self.sheet(sheet)?;
                self.keeps_one(sheet)?;
                self.act(sheet, None, true, |b| b.step(|m| m.delete_sheet(sheet)))?;
                self.info(self.near(sheet))
            }
            Edit::DuplicateSheet { sheet } => {
                self.sheet(sheet)?;
                self.act(sheet + 1, None, true, |b| {
                    b.step(|m| m.duplicate_sheet(sheet))
                })?;
                self.info(sheet + 1)
            }
            Edit::MoveSheet { sheet, to } => {
                self.act(to, None, false, |b| b.step(|m| m.move_sheet(sheet, to)))?;
                self.info(self.near(to))
            }
            Edit::HideSheet { sheet, hidden } => {
                self.sheet(sheet)?;
                if hidden {
                    self.keeps_one(sheet)?;
                }
                self.act(sheet, None, false, |b| {
                    b.step(|m| {
                        if hidden {
                            m.hide_sheet(sheet)
                        } else {
                            m.unhide_sheet(sheet)
                        }
                    })
                })?;
                self.info(self.near(sheet))
            }
        }
    }

    /// Excel does not open a file without a sheet to show.
    fn keeps_one(&self, sheet: u32) -> Result<()> {
        (0..self.sheet_count())
            .any(|s| s != sheet && self.is_shown(s))
            .then_some(())
            .ok_or_else(|| refused("A workbook needs at least one sheet."))
    }

    fn input(&mut self, cell: Place, text: &str) -> Result<()> {
        let Place { sheet, row, column } = cell;
        if text.chars().count() > 32_767 {
            return Err(refused("A cell holds at most 32,767 characters."));
        }
        self.step(|m| m.set_user_input(sheet, row, column, text))?;
        if text.contains('\n') && !text.starts_with('=') {
            let area = range_of(cell).area();
            self.step(|m| m.update_range_style(&area, "alignment.wrap_text", "true"))?;
        }
        Ok(())
    }

    /// Whole rows and columns keep their look themselves. Anything else is set cell by cell.
    fn styled(&self, range: Range) -> Result<Range> {
        let range = range.checked()?;
        if range.height == LAST_ROW && range.width == LAST_COLUMN {
            // All cells: the columns that are in use, and a few more.
            let columns = self.used(range.sheet)?.1;
            return Ok(Range {
                width: (columns + 26).min(LAST_COLUMN),
                ..range
            });
        }
        let whole = range.height == LAST_ROW || range.width == LAST_COLUMN;
        if !whole && range.cells() > MAX_CELLS {
            return Err(refused(
                "These are too many cells at once. Select whole columns instead.",
            ));
        }
        Ok(range)
    }

    /// Wrapped and large text needs higher rows.
    fn make_room(&mut self, range: Range) -> Result<()> {
        let Some(range) = self.trimmed(range)?.filter(|r| r.height <= 2000) else {
            return Ok(());
        };
        let sheet = range.sheet;
        for row in range.rows() {
            let mut needed = 0.0_f64;
            for column in range.columns() {
                let text = self
                    .model
                    .get_formatted_cell_value(sheet, row, column)
                    .map_err(refused)?;
                if text.is_empty() {
                    continue;
                }
                let style = self
                    .model
                    .get_cell_style(sheet, row, column)
                    .map_err(refused)?;
                // The usual sizes are shown as one, as in `look`.
                let size = Some(style.font.sz).filter(|s| !(10..=13).contains(s));
                let scale = f64::from(size.unwrap_or(11)) / 11.0;
                let mut lines = 1.0;
                if style.alignment.is_some_and(|a| a.wrap_text) {
                    let width = self
                        .model
                        .get_column_width(sheet, column)
                        .map_err(refused)?;
                    let fits = ((width - 18.0) / (7.2 * scale)).max(1.0);
                    lines = text
                        .split('\n')
                        .map(|l| (l.chars().count() as f64 / fits).ceil().max(1.0))
                        .sum::<f64>()
                        .min(30.0);
                }
                needed = needed.max(lines * LINE * scale + 9.0);
            }
            let height = (needed / ROW_SCALE).min(400.0);
            let now = self.model.get_row_height(sheet, row).map_err(refused)?;
            if height > now + 0.5 {
                self.step(|m| m.set_rows_height(sheet, row, row, height))?;
            }
        }
        Ok(())
    }

    fn borders(&mut self, range: Range, lines: Lines) -> Result<()> {
        // Cell by cell, so whole columns end where the content does.
        let range = if range.cells() > 200_000 {
            self.trimmed(range)?.unwrap_or(Range {
                height: range.height.min(100),
                width: range.width.min(26),
                ..range
            })
        } else {
            range
        };
        let kind = match lines {
            Lines::All => "All",
            Lines::Outer => "Outer",
            Lines::Top => "Top",
            Lines::Bottom => "Bottom",
            Lines::None => "None",
        };
        let border: BorderArea =
            serde_json::from_value(json!({ "item": { "style": "thin" }, "type": kind }))
                .map_err(|e| refused(e.to_string()))?;
        self.step(|m| m.set_area_with_border(&range.area(), &border))
    }

    /// Continues `from` over the rest of `to`, which reaches further in one direction.
    fn fill(&mut self, from: Range, to: Range) -> Result<()> {
        if to.cells() > MAX_CELLS {
            return Err(refused("These are too many cells to fill at once."));
        }
        let area = from.area();
        if to.last_row() > from.last_row() {
            self.step(|m| m.auto_fill_rows(&area, to.last_row()))
        } else if to.row < from.row {
            self.step(|m| m.auto_fill_rows(&area, to.row))
        } else if to.last_column() > from.last_column() {
            self.step(|m| m.auto_fill_columns(&area, to.last_column()))
        } else if to.column < from.column {
            self.step(|m| m.auto_fill_columns(&area, to.column))
        } else {
            Ok(())
        }
    }

    pub fn copy(&self, range: Range, cut: bool, book: String) -> Result<Clip> {
        let range = range.checked()?;
        let one = Range {
            height: 1,
            width: 1,
            ..range
        };
        let range = self.trimmed(range)?.unwrap_or(one);
        if range.cells() > MAX_CELLS {
            return Err(refused("These are too many cells to copy at once."));
        }
        let mut looks = Looks::default();
        let mut rows = Vec::with_capacity(range.height as usize);
        let mut text = String::new();
        for row in range.rows() {
            let from = |column| (row, column, row);
            rows.push(self.clip_row(range, &mut looks, from)?);
            for column in range.columns() {
                if column > range.column {
                    text.push('\t');
                }
                let shown = self
                    .model
                    .get_formatted_cell_value(range.sheet, row, column)
                    .map_err(refused)?;
                if shown.contains(['\t', '\n', '"']) {
                    text.push('"');
                    text.push_str(&shown.replace('"', "\"\""));
                    text.push('"');
                } else {
                    text.push_str(&shown);
                }
            }
            text.push('\n');
        }
        text.pop();
        Ok(Clip {
            book,
            cut,
            text,
            range,
            rows,
        })
    }

    /// One row in IronCalc's form of copied cells: `{"1":{"text":…,"style":…},…}`. `from` gives the
    /// row and column of a cell, and the row that its formula is meant for.
    fn clip_row(
        &self,
        range: Range,
        looks: &mut Looks,
        from: impl Fn(i32) -> (i32, i32, i32),
    ) -> Result<String> {
        let sheet = range.sheet;
        let data = self.sheet(sheet)?;
        let mut json = String::from("{");
        for at in range.columns() {
            let (row, column, meant_for) = from(at);
            let cell = data.cell(row, column);
            let text = match cell.as_deref() {
                None | Some(Cell::EmptyCell { .. } | Cell::SpillCell { .. }) => String::new(),
                Some(Cell::NumberCell { v, .. }) => v.to_string(),
                // Without the sign, text such as 007 would come back as a number.
                Some(Cell::SharedString { .. }) => {
                    let text = self
                        .model()
                        .get_localized_cell_content(sheet, row, column)
                        .map_err(refused)?;
                    if text.starts_with('\'') {
                        text
                    } else {
                        format!("'{text}")
                    }
                }
                Some(_) => self
                    .model()
                    .extend_to(sheet, row, column, meant_for, column)
                    .map_err(refused)?,
            };
            let spill = matches!(cell.as_deref(), Some(Cell::SpillCell { .. }));
            let text = serde_json::to_string(&text).map_err(|e| refused(e.to_string()))?;
            let look = looks.get(self.model(), sheet, row, column)?;
            let link = match data.links.get(&(row, column)) {
                Some(link) => serde_json::to_string(link).map_err(|e| refused(e.to_string()))?,
                None => "null".into(),
            };
            if json.len() > 1 {
                json.push(',');
            }
            json.push_str(&format!(
                "\"{at}\":{{\"text\":{text},\"is_spill\":{spill},\"style\":{look},\"link\":{link}}}"
            ));
        }
        json.push('}');
        Ok(json)
    }

    /// Puts prepared rows at the top left of `at`, as one step.
    fn put(&mut self, source: Range, rows: &[String], at: Place, cut: bool) -> Result<()> {
        let mut data = ClipboardData::new();
        for (row, json) in source.rows().zip(rows) {
            let cells = serde_json::from_str(json).map_err(|e| refused(e.to_string()))?;
            data.insert(row, cells);
        }
        let corners = (
            source.row,
            source.column,
            source.last_row(),
            source.last_column(),
        );
        self.model.set_selected_sheet(at.sheet).map_err(refused)?;
        self.model
            .set_selected_cell(at.row, at.column)
            .map_err(refused)?;
        self.step(|m| m.paste_from_clipboard(source.sheet, corners, &data, cut))
    }

    /// Where a block of this size goes: once at the corner, or repeated if it fits the selection
    /// a whole number of times.
    fn tiles(&self, range: Range, height: i32, width: i32) -> Result<(Range, Vec<Place>)> {
        let mut range = range.checked()?;
        if range.height == LAST_ROW || range.width == LAST_COLUMN {
            // A whole column is a place to put something, not a million copies.
            (range.height, range.width) = (height, width);
        }
        let whole = range.height % height == 0 && range.width % width == 0;
        let (down, across) = if whole {
            (range.height / height, range.width / width)
        } else {
            (1, 1)
        };
        if i64::from(down) * i64::from(across) > i64::from(MAX_TILES) {
            return Err(refused(
                "These are too many copies at once. Drag the corner of the cell instead.",
            ));
        }
        let all = Range {
            height: down * height,
            width: across * width,
            ..range
        }
        .checked()?;
        let places = (0..down)
            .flat_map(|d| (0..across).map(move |a| (d, a)))
            .map(|(d, a)| Place {
                sheet: range.sheet,
                row: range.row + d * height,
                column: range.column + a * width,
            })
            .collect();
        Ok((all, places))
    }

    pub fn paste(&mut self, range: Range, clip: &Clip) -> Result<Info> {
        self.sheet(clip.range.sheet)?;
        let (all, mut places) = self.tiles(range, clip.range.height, clip.range.width)?;
        if clip.cut {
            places.truncate(1);
        }
        self.act(range.sheet, Some(all), true, |b| {
            places
                .into_iter()
                .try_for_each(|at| b.put(clip.range, &clip.rows, at, clip.cut))
        })?;
        self.widen(all)?;
        self.info_about(range.sheet, Some(all))
    }

    /// Text from another program. It is taken in as if it had been typed.
    pub fn paste_text(&mut self, range: Range, text: &str) -> Result<Info> {
        let mut rows = parse_tabs(text);
        let width = rows.iter().map(Vec::len).max().unwrap_or(0);
        if width == 0 {
            return self.info(range.sheet);
        }
        if (rows.len() * width) as i64 > MAX_CELLS {
            return Err(refused("This is too much to paste at once."));
        }
        let mut writer = csv::WriterBuilder::new()
            .delimiter(b'\t')
            .from_writer(Vec::new());
        for row in &mut rows {
            row.resize(width, String::new());
            writer
                .write_record(row.iter())
                .map_err(|e| refused(e.to_string()))?;
        }
        let bytes = writer.into_inner().map_err(|e| refused(e.to_string()))?;
        let table = String::from_utf8_lossy(&bytes);
        let (all, places) = self.tiles(range, rows.len() as i32, width as i32)?;
        self.act(range.sheet, Some(all), true, |b| {
            for at in places {
                b.model.set_selected_sheet(at.sheet).map_err(refused)?;
                b.model
                    .set_selected_cell(at.row, at.column)
                    .map_err(refused)?;
                // It reads the first line as data too, and needs the corner only.
                b.step(|m| m.paste_csv_string(&range_of(at).area(), &table))?;
            }
            Ok(())
        })?;
        self.widen(all)?;
        self.info_about(range.sheet, Some(all))
    }

    fn is_empty(&self, sheet: u32, row: i32, column: i32) -> bool {
        self.sheet(sheet)
            .ok()
            .and_then(|s| s.cell(row, column))
            .is_none_or(|cell| is_empty(&cell, self.model()))
    }

    /// The filled block around a cell, like Excel's current region.
    fn region(&self, cell: Place) -> Result<Range> {
        let Place { sheet, row, column } = cell;
        let (last_row, last_column) = self.used(sheet)?;
        let (mut top, mut bottom, mut left, mut right) = (row, row, column, column);
        let filled = |row: i32, column: i32| {
            (1..=last_row).contains(&row)
                && (1..=last_column).contains(&column)
                && !self.is_empty(sheet, row, column)
        };
        loop {
            let before = (top, bottom, left, right);
            while (left - 1..=right + 1).any(|c| filled(bottom + 1, c)) {
                bottom += 1;
            }
            while (left - 1..=right + 1).any(|c| filled(top - 1, c)) {
                top -= 1;
            }
            while (top - 1..=bottom + 1).any(|r| filled(r, right + 1)) {
                right += 1;
            }
            while (top - 1..=bottom + 1).any(|r| filled(r, left - 1)) {
                left -= 1;
            }
            if before == (top, bottom, left, right) {
                break;
            }
        }
        // A selected cell beside the block belongs to it only if it has something in it.
        Ok(Range {
            sheet,
            row: top,
            column: left,
            height: bottom - top + 1,
            width: right - left + 1,
        })
    }

    fn sort(&mut self, range: Range, column: i32, descending: bool) -> Result<Range> {
        let asked = range.checked()?;
        let cell = Place {
            sheet: asked.sheet,
            row: asked.row,
            column,
        };
        // One cell stands for the list around it.
        let all = if asked.cells() == 1 {
            self.region(cell)?
        } else {
            asked
        };
        let nothing = || refused("There is nothing to sort here.");
        let all = self.trimmed(all)?.ok_or_else(nothing)?;
        if !all.columns().contains(&column) {
            return Err(nothing());
        }
        if all.cells() > MAX_CELLS {
            return Err(refused("These are too many cells to sort at once."));
        }
        let sheet = all.sheet;
        let data = self.sheet(sheet)?;
        if data
            .merged_cells
            .iter()
            .any(|m| m.intersects(all.row, all.column, all.width, all.height))
        {
            return Err(refused(
                "Merged cells cannot be sorted. Split them first, then sort.",
            ));
        }
        for row in all.rows() {
            let mut cells =
                data.sheet_data
                    .cells_in_row_between(row, all.column, all.last_column());
            if cells.any(|(_, cell)| {
                matches!(*cell, Cell::ArrayFormula { .. } | Cell::SpillCell { .. })
            }) {
                return Err(refused(
                    "A formula in this list fills several cells. Such a list cannot be sorted.",
                ));
            }
        }
        let mut body = all;
        if self.has_heading(all)? {
            body.row += 1;
            body.height -= 1;
        }
        let mut order: Vec<(Key, i32)> = body
            .rows()
            .map(|row| (self.key(sheet, row, column), row))
            .collect();
        // Empty cells come last in both directions. Equal ones keep their order.
        order.sort_by(|(a, _), (b, _)| {
            let compared = a.compare(b);
            if descending && *a != Key::Empty && *b != Key::Empty {
                compared.reverse()
            } else {
                compared
            }
        });
        if order
            .iter()
            .zip(body.rows())
            .all(|((_, from), to)| *from == to)
        {
            return Ok(all);
        }
        let mut looks = Looks::default();
        let rows = order
            .iter()
            .zip(body.rows())
            .map(|((_, from), to)| self.clip_row(body, &mut looks, |c| (*from, c, to)))
            .collect::<Result<Vec<_>>>()?;
        let corner = Place {
            sheet,
            row: body.row,
            column: body.column,
        };
        self.act(sheet, Some(all), true, |b| {
            b.put(body, &rows, corner, false)
        })?;
        Ok(all)
    }

    /// The first row is a heading if it is all text, and stands out: something below it is no
    /// text, or it is bold and the next one is not.
    fn has_heading(&self, range: Range) -> Result<bool> {
        if range.height < 2 {
            return Ok(false);
        }
        let is_text = |row: i32, column: i32| {
            !self.is_empty(range.sheet, row, column)
                && self.kind(range.sheet, row, column) == Kind::Text
        };
        let bold = |row: i32| {
            self.model
                .get_cell_style(range.sheet, row, range.column)
                .map(|s| s.font.b)
                .map_err(refused)
        };
        let filled: Vec<i32> = range
            .columns()
            .filter(|c| !self.is_empty(range.sheet, range.row, *c))
            .collect();
        if filled.is_empty() || !filled.iter().all(|c| is_text(range.row, *c)) {
            return Ok(false);
        }
        let next = range.row + 1;
        let differs = filled
            .iter()
            .any(|c| !self.is_empty(range.sheet, next, *c) && !is_text(next, *c));
        Ok(differs || (bold(range.row)? && !bold(next)?))
    }

    fn key(&self, sheet: u32, row: i32, column: i32) -> Key {
        match self.model().get_cell_value_by_index(sheet, row, column) {
            Ok(CellValue::Number(n)) => Key::Number(n),
            Ok(CellValue::Boolean(b)) => Key::Bool(b),
            Ok(CellValue::String(s)) if s.is_empty() => Key::Empty,
            Ok(CellValue::String(s)) => {
                if self.kind(sheet, row, column) == Kind::Other {
                    Key::Error
                } else {
                    Key::Text(s.to_lowercase())
                }
            }
            _ => Key::Empty,
        }
    }
}

/// In the order in which Excel sorts.
#[derive(PartialEq)]
enum Key {
    Number(f64),
    Text(String),
    Bool(bool),
    Error,
    Empty,
}

impl Key {
    fn rank(&self) -> u8 {
        match self {
            Self::Number(_) => 0,
            Self::Text(_) => 1,
            Self::Bool(_) => 2,
            Self::Error => 3,
            Self::Empty => 4,
        }
    }

    fn compare(&self, other: &Self) -> std::cmp::Ordering {
        match (self, other) {
            (Self::Number(a), Self::Number(b)) => a.total_cmp(b),
            (Self::Text(a), Self::Text(b)) => a.cmp(b),
            (Self::Bool(a), Self::Bool(b)) => a.cmp(b),
            _ => self.rank().cmp(&other.rank()),
        }
    }
}

/// The looks of cells as JSON, each made once.
#[derive(Default)]
struct Looks(HashMap<i32, String>);

impl Looks {
    fn get(&mut self, model: &Model<'_>, sheet: u32, row: i32, column: i32) -> Result<&str> {
        let index = model
            .get_cell_style_index(sheet, row, column)
            .map_err(refused)?;
        match self.0.entry(index) {
            Entry::Occupied(known) => Ok(known.into_mut()),
            Entry::Vacant(new) => {
                let style = model
                    .get_style_for_cell(sheet, row, column)
                    .map_err(refused)?;
                let json = serde_json::to_string(&style).map_err(|e| refused(e.to_string()))?;
                Ok(new.insert(json))
            }
        }
    }
}

pub fn range_of(cell: Place) -> Range {
    Range {
        sheet: cell.sheet,
        row: cell.row,
        column: cell.column,
        height: 1,
        width: 1,
    }
}

fn whole_rows(sheet: u32, row: i32, count: i32) -> Range {
    Range {
        sheet,
        row,
        column: 1,
        height: count,
        width: LAST_COLUMN,
    }
}

fn whole_columns(sheet: u32, column: i32, count: i32) -> Range {
    Range {
        sheet,
        row: 1,
        column,
        height: LAST_ROW,
        width: count,
    }
}

fn number(cell: &Cell) -> Option<f64> {
    match cell {
        Cell::NumberCell { v, .. } => Some(*v),
        Cell::CellFormula { v, .. } | Cell::ArrayFormula { v, .. } => match v {
            FormulaValue::Number(n) => Some(*n),
            _ => None,
        },
        Cell::SpillCell {
            v: SpillValue::Number(n),
            ..
        } => Some(*n),
        _ => None,
    }
}

fn is_empty(cell: &Cell, model: &Model<'_>) -> bool {
    match cell {
        Cell::EmptyCell { .. } => true,
        Cell::SharedString { si, .. } => model
            .workbook
            .shared_strings
            .get(*si as usize)
            .is_none_or(String::is_empty),
        _ => false,
    }
}

/// Text that would become something else if it were typed: a number, a date, a formula.
fn is_ambiguous(text: &str) -> bool {
    let Some(first) = text.chars().next() else {
        return false;
    };
    if matches!(first, '=' | '+' | '-' | '#')
        || text.eq_ignore_ascii_case("true")
        || text.eq_ignore_ascii_case("false")
    {
        return true;
    }
    let lower = text.to_ascii_lowercase();
    let month = [
        "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
    ]
    .iter()
    .any(|m| lower.contains(m));
    text.contains(|c: char| c.is_ascii_digit())
        && (month || !text.contains(|c: char| c.is_alphabetic() && !matches!(c, 'e' | 'E')))
}

/// Text from the clipboard: tabs between the cells, and quotes around cells with line breaks.
fn parse_tabs(text: &str) -> Vec<Vec<String>> {
    let text = text.replace("\r\n", "\n").replace('\r', "\n");
    let text = text.strip_suffix('\n').unwrap_or(&text);
    if text.is_empty() {
        return Vec::new();
    }
    let mut rows = Vec::new();
    let mut row = Vec::new();
    let mut cell = String::new();
    let mut quoted = false;
    let mut chars = text.chars().peekable();
    // A quote means something only at the start of a cell.
    let mut start = true;
    while let Some(c) = chars.next() {
        match c {
            '"' if quoted && chars.peek() == Some(&'"') => {
                chars.next();
                cell.push('"');
            }
            '"' if quoted => quoted = false,
            c if quoted => cell.push(c),
            '"' if start => quoted = true,
            '\t' | '\n' => {
                row.push(std::mem::take(&mut cell));
                if c == '\n' {
                    rows.push(std::mem::take(&mut row));
                }
            }
            c => cell.push(c),
        }
        start = !quoted && matches!(c, '\t' | '\n');
    }
    row.push(cell);
    rows.push(row);
    rows
}
