//! IronCalc takes for granted that an Excel file is complete, and a panic would close the app.
//! This looks at the parts it relies on first, fills in what small programs leave out, and says no
//! to the rest.

use std::collections::HashMap;
use std::io::{Cursor, Read, Write};

use ironcalc::base::types::{CellXfs, Workbook};
use quick_xml::Reader;
use quick_xml::events::Event;

/// Parts that are read whole are small, except in a file that wants to do harm.
const MAX_PART: u64 = 50_000_000;
/// Looks that a workbook may have. Excel stops at 65,490.
const MAX_LOOKS: i32 = 70_000;

/// Without comments, which we do not show, one with an empty text cannot do harm.
const KEPT_LINKS: [&str; 2] = ["/hyperlink", "/table"];

/// What a file needs in `xl/styles.xml`, and the least that will do.
const LOOK_PARTS: [(&str, &str); 6] = [
    (
        "fonts",
        "<fonts><font><sz val=\"11\"/><name val=\"Calibri\"/><family val=\"2\"/></font></fonts>",
    ),
    (
        "fills",
        "<fills><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill></fills>",
    ),
    ("borders", "<borders><border/></borders>"),
    (
        "cellStyleXfs",
        "<cellStyleXfs><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs>",
    ),
    (
        "cellXfs",
        "<cellXfs><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\"/></cellXfs>",
    ),
    (
        "cellStyles",
        "<cellStyles><cellStyle name=\"Normal\" xfId=\"0\" builtinId=\"0\"/></cellStyles>",
    ),
];

type Zip<'a> = zip::ZipArchive<Cursor<&'a [u8]>>;
/// Attributes by their name without the prefix, as they are written in the file.
type Element = (String, HashMap<String, String>);

fn part(zip: &mut Zip<'_>, name: &str) -> Option<String> {
    let mut text = String::new();
    zip.by_name(name)
        .ok()?
        .take(MAX_PART)
        .read_to_string(&mut text)
        .ok()?;
    Some(text)
}

fn elements(xml: &str) -> Option<Vec<Element>> {
    let mut reader = Reader::from_str(xml);
    let mut found = Vec::new();
    loop {
        match reader.read_event().ok()? {
            Event::Start(e) | Event::Empty(e) => {
                let mut attributes = HashMap::new();
                for attribute in e.attributes() {
                    let attribute = attribute.ok()?;
                    attributes.insert(
                        attribute.key.local_name().as_ref().to_owned(),
                        attribute.value.into_owned(),
                    );
                }
                found.push((e.local_name().as_ref().to_owned(), attributes));
            }
            Event::Eof => return Some(found),
            _ => {}
        }
    }
}

/// The file as IronCalc can read it. None if it cannot.
pub fn prepare(bytes: &[u8]) -> Option<Vec<u8>> {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).ok()?;
    let links: HashMap<String, (String, String)> =
        elements(&part(&mut zip, "xl/_rels/workbook.xml.rels")?)?
            .into_iter()
            .filter(|(name, _)| name == "Relationship")
            .map(|(_, mut a)| Some((a.remove("Id")?, (a.remove("Type")?, a.remove("Target")?))))
            .collect::<Option<_>>()?;
    let workbook = elements(&part(&mut zip, "xl/workbook.xml")?)?;
    let sheets: Vec<&Element> = workbook
        .iter()
        .filter(|(name, _)| name == "sheet")
        .collect();
    let mut readable = 0;
    for (_, sheet) in &sheets {
        let (kind, target) = links.get(sheet.get("id")?)?;
        if kind.ends_with("worksheet") {
            let path = target
                .strip_prefix('/')
                .map_or_else(|| format!("xl/{target}"), str::to_owned);
            if !path.contains("/worksheets/") {
                return None;
            }
            readable += 1;
        }
    }
    let names_fit = workbook
        .iter()
        .filter(|(name, _)| name == "definedName")
        .filter_map(|(_, a)| a.get("localSheetId"))
        .all(|index| index.parse::<usize>().is_ok_and(|i| i < sheets.len()));
    if readable == 0 || !names_fit {
        return None;
    }

    let mut changed: HashMap<String, String> = HashMap::new();
    // LibreOffice writes "true" where Excel writes "1". IronCalc knows only "1" for these two.
    let written = part(&mut zip, "xl/styles.xml")?;
    let looks = written.replace("wrapText=\"true\"", "wrapText=\"1\"");
    let there = elements(&looks)?;
    let missing: String = LOOK_PARTS
        .iter()
        .filter(|(name, _)| !there.iter().any(|(n, _)| n == name))
        .map(|(_, least)| *least)
        .collect();
    if !missing.is_empty() {
        let (start, end) = looks.split_at(looks.rfind("</")?);
        changed.insert("xl/styles.xml".into(), format!("{start}{missing}{end}"));
    } else if looks != written {
        changed.insert("xl/styles.xml".into(), looks);
    }
    let names: Vec<String> = zip
        .file_names()
        .filter_map(|name| Some(name.ok()?.into_owned()))
        .collect();
    for name in names
        .iter()
        .filter(|n| n.starts_with("xl/worksheets/_rels/"))
    {
        let Some(xml) = part(&mut zip, name) else {
            continue;
        };
        let mut kept = String::from(
            "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">",
        );
        for (_, a) in elements(&xml)?.iter().filter(|(n, _)| n == "Relationship") {
            let (id, kind, target) = (a.get("Id")?, a.get("Type")?, a.get("Target")?);
            let known = KEPT_LINKS.iter().any(|k| kind.ends_with(k));
            let table = kind.ends_with("/table");
            if known && (!table || target.starts_with("..") || target.starts_with('/')) {
                kept.push_str(&format!(
                    "<Relationship Id=\"{}\" Type=\"{}\" Target=\"{}\"/>",
                    id.replace('"', "&quot;"),
                    kind.replace('"', "&quot;"),
                    target.replace('"', "&quot;"),
                ));
            }
        }
        kept.push_str("</Relationships>");
        changed.insert(name.clone(), kept);
    }
    const LINES: &str = "showGridLines=\"true\"";
    for name in names
        .iter()
        .filter(|n| n.starts_with("xl/worksheets/") && n.ends_with(".xml"))
    {
        let mut start = Vec::new();
        let mut entry = zip.by_name(name).ok()?;
        let whole = entry.size() < MAX_PART;
        // It stands before the cells.
        entry.by_ref().take(8192).read_to_end(&mut start).ok()?;
        drop(entry);
        if whole && String::from_utf8_lossy(&start).contains(LINES) {
            let xml = part(&mut zip, name)?;
            changed.insert(name.clone(), xml.replacen(LINES, "showGridLines=\"1\"", 1));
        }
    }
    if changed.is_empty() {
        return Some(bytes.to_vec());
    }
    let mut to = zip::ZipWriter::new(Cursor::new(Vec::with_capacity(bytes.len())));
    for i in 0..zip.len() {
        let entry = zip.by_index_raw(i).ok()?;
        let name = entry.name().ok()?.into_owned();
        match changed.get(&name) {
            Some(text) => {
                drop(entry);
                to.start_file(name.as_str(), zip::write::SimpleFileOptions::default())
                    .ok()?;
                to.write_all(text.as_bytes()).ok()?;
            }
            None => to.raw_copy_file(entry).ok()?,
        }
    }
    Some(to.finish().ok()?.into_inner())
}

/// Numbers of looks that point nowhere get the standard look.
pub fn settle(book: &mut Workbook) -> bool {
    let looks = &mut book.styles;
    if looks.fonts.is_empty() || looks.fills.is_empty() || looks.borders.is_empty() {
        return false;
    }
    let fix = |id: &mut i32, count: usize| {
        if usize::try_from(*id).map_or(true, |i| i >= count) {
            *id = 0;
        }
    };
    let (fonts, fills, borders) = (looks.fonts.len(), looks.fills.len(), looks.borders.len());
    for look in &mut looks.cell_xfs {
        fix(&mut look.font_id, fonts);
        fix(&mut look.fill_id, fills);
        fix(&mut look.border_id, borders);
        fix(&mut look.xf_id, looks.cell_style_xfs.len());
    }
    for look in &mut looks.cell_style_xfs {
        fix(&mut look.font_id, fonts);
        fix(&mut look.fill_id, fills);
        fix(&mut look.border_id, borders);
    }
    let mut last = 0;
    for sheet in &book.worksheets {
        let cells = sheet
            .sheet_data
            .cells()
            .map(|(_, _, cell)| cell.get_style());
        let rows = sheet.rows.iter().map(|r| r.s);
        let columns = sheet.cols.iter().filter_map(|c| c.style);
        for look in cells.chain(rows).chain(columns) {
            if !(0..MAX_LOOKS).contains(&look) {
                return false;
            }
            last = last.max(look);
        }
    }
    while book.styles.cell_xfs.len() <= last as usize {
        book.styles.cell_xfs.push(CellXfs::default());
    }
    true
}
