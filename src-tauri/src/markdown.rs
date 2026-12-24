//! Files of the Markdown app: opening, saving, pictures beside them, and exports (ADR-017).
//!
//! `save_markdown` is the only place in the app that writes to a file the user already has.

use std::path::{Component, Path, PathBuf};
use std::time::{Instant, UNIX_EPOCH};

use lopdf::{Dictionary, Document, Object, Stream, dictionary};
use serde::Serialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager};

use crate::document;
use crate::engine::error::EngineError;
use crate::engine::output::{Pending, file_name};
use crate::jobs::JobResult;
use crate::print::{self, Content, Sheet};
use crate::windows::Kind;

const MAX_PICTURE: u64 = 50 * 1024 * 1024;

pub async fn off_main<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, EngineError> + Send + 'static,
) -> Result<T, EngineError> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| EngineError::Write(e.to_string()))?
}

fn has_extension(path: &Path, list: &[&str]) -> bool {
    path.extension()
        .is_some_and(|e| list.iter().any(|known| e.eq_ignore_ascii_case(known)))
}

/// Only these can be written to.
fn is_markdown(path: &Path) -> bool {
    Kind::of(path) == Some(Kind::Markdown) || has_extension(path, &["txt"])
}

/// Changes whenever the file does.
pub fn stamp(path: &Path) -> Result<String, EngineError> {
    let info = std::fs::metadata(path).map_err(EngineError::from_file_io)?;
    let time = info
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |t| t.as_nanos());
    Ok(format!("{time}-{}", info.len()))
}

#[derive(Debug, Serialize)]
pub struct MarkdownFile {
    text: String,
    stamp: String,
}

fn open(path: &Path) -> Result<MarkdownFile, EngineError> {
    if !is_markdown(path) && !has_extension(path, &["html", "htm"]) {
        return Err(EngineError::NotText);
    }
    // First the stamp: a change in between is then noticed later, not missed.
    let stamp = stamp(path)?;
    let (text, cut) = document::read_text(path)?.into_parts();
    if cut {
        return Err(EngineError::TextTooLarge);
    }
    Ok(MarkdownFile { text, stamp })
}

/// Writes the text in place of the file. `expected` is the stamp from opening it: a file that
/// somebody else changed since then is left alone.
fn save(path: &Path, text: &str, expected: Option<&str>) -> Result<String, EngineError> {
    if !is_markdown(path) {
        return Err(EngineError::NotText);
    }
    // Through a link, the real file gets the text, and the link stays one.
    let real = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_owned());
    if let Some(expected) = expected
        && real.exists()
        && stamp(&real)? != expected
    {
        return Err(EngineError::FileChanged);
    }
    let folder = real.parent().ok_or(EngineError::FolderMissing)?;
    let file = Pending::write(folder, |w| {
        std::io::Write::write_all(w, text.as_bytes()).map_err(|e| EngineError::Write(e.to_string()))
    })?;
    file.replace(&real)?;
    stamp(&real)
}

/// The address of a picture as a document would write it. None on another drive.
fn relative(file: &Path, picture: &Path) -> Option<String> {
    let from: Vec<Component> = file.parent()?.components().collect();
    let to: Vec<Component> = picture.components().collect();
    let same = from.iter().zip(&to).take_while(|(a, b)| a == b).count();
    // Nothing in common means another drive or server.
    if same == 0 {
        return None;
    }
    let up = from[same..].iter().map(|_| "..".to_owned());
    let down = to[same..]
        .iter()
        .map(|c| c.as_os_str().to_string_lossy().into_owned());
    Some(up.chain(down).collect::<Vec<_>>().join("/"))
}

fn picture(file: &Path, address: &str) -> Option<PathBuf> {
    document::beside(file, address).filter(|p| Kind::of(p) == Some(Kind::Image))
}

#[tauri::command]
pub async fn open_markdown(path: PathBuf) -> Result<MarkdownFile, EngineError> {
    off_main(move || open(&path)).await
}

#[tauri::command]
pub async fn save_markdown(
    path: PathBuf,
    text: String,
    expected: Option<String>,
) -> Result<String, EngineError> {
    off_main(move || save(&path, &text, expected.as_deref())).await
}

/// What the files look like now. None for those that are gone.
#[tauri::command]
pub async fn markdown_stamps(paths: Vec<PathBuf>) -> Result<Vec<Option<String>>, EngineError> {
    off_main(move || Ok(paths.iter().map(|p| stamp(p).ok()).collect())).await
}

/// The path of a picture beside the document, for showing it.
#[tauri::command]
pub async fn markdown_picture(
    app: AppHandle,
    file: PathBuf,
    address: String,
) -> Result<Option<PathBuf>, EngineError> {
    let found = off_main(move || Ok(picture(&file, &address))).await?;
    Ok(found.filter(|p| app.asset_protocol_scope().allow_file(p).is_ok()))
}

/// The same picture as bytes, to put it into an export.
#[tauri::command]
pub async fn markdown_picture_bytes(
    file: PathBuf,
    address: String,
) -> Result<Response, EngineError> {
    off_main(move || {
        let path = picture(&file, &address).ok_or(EngineError::NotFound)?;
        let size = std::fs::metadata(&path).map_err(EngineError::from_file_io)?;
        if size.len() > MAX_PICTURE {
            return Err(EngineError::PreviewTooLarge);
        }
        let bytes = std::fs::read(&path).map_err(EngineError::from_file_io)?;
        Ok(Response::new(bytes))
    })
    .await
}

#[tauri::command]
pub fn markdown_relative(file: PathBuf, picture: PathBuf) -> Option<String> {
    relative(&file, &picture)
}

pub fn result(job_id: String, path: PathBuf, started: Instant) -> Result<JobResult, EngineError> {
    let size = std::fs::metadata(&path).map_err(EngineError::from_file_io)?;
    Ok(JobResult {
        job_id,
        output_bytes: size.len(),
        output_paths: vec![path],
        duration_ms: started.elapsed().as_millis() as u64,
    })
}

/// Writes a Word or HTML file that the window has made. The bytes are the body of the call,
/// so a document full of pictures is not turned into text first.
#[tauri::command]
pub async fn export_document(request: Request<'_>) -> Result<JobResult, EngineError> {
    let started = Instant::now();
    let header = |name: &str| {
        let value = request.headers().get(name)?.to_str().ok()?;
        Some(percent_decode(value))
    };
    let invalid = || EngineError::Write("the request is not valid".into());
    let job_id = header("job-id").ok_or_else(invalid)?;
    let to = PathBuf::from(header("out-path").ok_or_else(invalid)?);
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(invalid());
    };
    let bytes = bytes.clone();
    off_main(move || {
        let extension = ["docx", "html"]
            .into_iter()
            .find(|e| has_extension(&to, &[*e]))
            .ok_or(EngineError::NotText)?;
        let path = publish(&to, extension, &bytes)?;
        result(job_id, path, started)
    })
    .await
}

fn publish(to: &Path, extension: &str, bytes: &[u8]) -> Result<PathBuf, EngineError> {
    let folder = to.parent().ok_or(EngineError::FolderMissing)?;
    let name = to.file_name().ok_or(EngineError::FolderMissing)?;
    let file = Pending::write(folder, |w| {
        std::io::Write::write_all(w, bytes).map_err(|e| EngineError::Write(e.to_string()))
    })?;
    file.publish(&file_name(&name.to_string_lossy(), extension))
}

/// Headers hold plain letters only, so the window encodes paths.
pub fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let code = (bytes[at] == b'%')
            .then(|| std::str::from_utf8(bytes.get(at + 1..at + 3)?).ok())
            .flatten()
            .and_then(|hex| u8::from_str_radix(hex, 16).ok());
        out.push(code.unwrap_or(bytes[at]));
        at += if code.is_some() { 3 } else { 1 };
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[tauri::command]
pub async fn export_markdown_pdf(
    app: AppHandle,
    job_id: String,
    content: Content,
    sheet: Sheet,
    page_numbers: bool,
    out_path: PathBuf,
) -> Result<JobResult, EngineError> {
    let started = Instant::now();
    let name = format!("mech-print-{}.pdf", uuid::Uuid::new_v4());
    let printed = app
        .path()
        .temp_dir()
        .map_err(|e| EngineError::Write(e.to_string()))?
        .join(name);
    let finished = print::to_pdf(&app, content, sheet, &printed).await;
    off_main(move || {
        let bytes = finished.and_then(|()| finish_pdf(&printed, sheet, page_numbers));
        let _ = std::fs::remove_file(&printed);
        result(job_id, publish(&out_path, "pdf", &bytes?)?, started)
    })
    .await
}

/// Checks what the system printed, and adds the page numbers.
fn finish_pdf(printed: &Path, sheet: Sheet, page_numbers: bool) -> Result<Vec<u8>, EngineError> {
    let mut doc = Document::load(printed).map_err(|_| EngineError::CheckFailed)?;
    let count = doc.get_pages().len();
    if count == 0 {
        return Err(EngineError::CheckFailed);
    }
    if !page_numbers {
        return std::fs::read(printed).map_err(EngineError::from_file_io);
    }
    number_pages(&mut doc, sheet).map_err(|_| EngineError::CheckFailed)?;
    let mut bytes = Vec::new();
    doc.save_to(&mut bytes)
        .map_err(|e| EngineError::Write(e.to_string()))?;
    Ok(bytes)
}

/// "3 / 9" in the middle of the lower margin. Courier is in every PDF program, so it needs no
/// font file, and all its characters are 0.6 wide.
fn number_pages(doc: &mut Document, sheet: Sheet) -> lopdf::Result<()> {
    const SIZE: f64 = 8.0;
    const NAME: &str = "MechNumbers";
    let pages = doc.get_pages();
    let count = pages.len();
    let font = doc.add_object(
        dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Courier" },
    );
    let before = doc.add_object(Stream::new(Dictionary::new(), b"q\n".to_vec()));
    for (number, page) in pages {
        let text = format!("{number} / {count}");
        let x = (sheet.width - text.len() as f64 * SIZE * 0.6) / 2.0;
        let y = (sheet.margin - SIZE) / 2.0;
        let content =
            format!("\nQ q 0.35 g BT /{NAME} {SIZE} Tf {x:.2} {y:.2} Td ({text}) Tj ET Q\n");
        let after = doc.add_object(Stream::new(Dictionary::new(), content.into_bytes()));

        // Copies, because pages can share their resources.
        let (own, shared) = doc.get_page_resources(page)?;
        let shared = shared.first().and_then(|id| doc.get_dictionary(*id).ok());
        let mut resources = own.or(shared).cloned().unwrap_or_default();
        let mut fonts = match resources.get(b"Font") {
            Ok(Object::Dictionary(fonts)) => fonts.clone(),
            Ok(Object::Reference(id)) => doc.get_dictionary(*id)?.clone(),
            _ => Dictionary::new(),
        };
        fonts.set(NAME, font);
        resources.set("Font", fonts);

        let mut parts: Vec<Object> = vec![before.into()];
        parts.extend(doc.get_page_contents(page).into_iter().map(Object::from));
        parts.push(after.into());
        let page = doc.get_object_mut(page)?.as_dict_mut()?;
        page.set("Contents", parts);
        page.set("Resources", resources);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mech-markdown-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(dir.join("img")).unwrap();
        dir
    }

    #[test]
    fn saves_only_what_was_opened() {
        let dir = folder();
        let path = dir.join("a.md");
        let first = save(&path, "one", None).unwrap();
        assert_eq!(open(&path).unwrap().stamp, first);
        let second = save(&path, "two!", Some(&first)).unwrap();
        assert_eq!(open(&path).unwrap().text, "two!");

        std::fs::write(&path, "somebody else").unwrap();
        let refused = save(&path, "three", Some(&second));
        assert!(matches!(refused, Err(EngineError::FileChanged)));
        assert_eq!(open(&path).unwrap().text, "somebody else");
        save(&path, "three", None).unwrap();

        // A deleted file comes back, and nothing but the document is left in the folder.
        std::fs::remove_file(&path).unwrap();
        save(&path, "four", Some(&second)).unwrap();
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 2);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn other_files_are_never_written() {
        let dir = folder();
        let path = dir.join("a.pdf");
        std::fs::write(&path, "original").unwrap();
        assert!(save(&path, "text", None).is_err());
        assert!(save(&dir.join("page.html"), "text", None).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"original");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn picture_addresses_are_relative() {
        let dir = folder();
        let (file, inside) = (dir.join("a.md"), dir.join("img").join("b c.png"));
        assert_eq!(relative(&file, &inside).as_deref(), Some("img/b c.png"));
        let beside = relative(&dir.join("img").join("a.md"), &dir.join("b.png"));
        assert_eq!(beside.as_deref(), Some("../b.png"));
        std::fs::write(&inside, "x").unwrap();
        assert!(picture(&file, "img/b c.png").is_some());
        assert!(picture(&file, "img/other.png").is_none());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn headers_carry_any_path() {
        assert_eq!(percent_decode("C%3A%5Ca%20%C3%BC.docx"), "C:\\a ü.docx");
        assert_eq!(percent_decode("100%"), "100%");
    }

    #[test]
    fn every_page_gets_its_number() {
        let mut doc = Document::with_version("1.5");
        let tree = doc.new_object_id();
        let kids: Vec<Object> = (0..2)
            .map(|_| {
                let content = doc.add_object(Stream::new(Dictionary::new(), b"0 0 m".to_vec()));
                doc.add_object(
                    dictionary! { "Type" => "Page", "Parent" => tree, "Contents" => content },
                )
                .into()
            })
            .collect();
        doc.objects.insert(
            tree,
            dictionary! {
                "Type" => "Pages", "Count" => 2, "Kids" => kids,
                "Resources" => dictionary! { "Font" => dictionary! { "Own" => Object::Null } },
            }
            .into(),
        );
        let catalog = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => tree });
        doc.trailer.set("Root", catalog);
        let sheet = Sheet {
            width: 595.0,
            height: 842.0,
            margin: 56.0,
        };
        number_pages(&mut doc, sheet).unwrap();
        for (number, page) in doc.get_pages() {
            let content = doc.get_page_content(page);
            let text = String::from_utf8(content).unwrap();
            assert!(text.contains(&format!("({number} / 2) Tj")), "{text}");
            let (own, _) = doc.get_page_resources(page).unwrap();
            let fonts = own.unwrap().get(b"Font").unwrap().as_dict().unwrap();
            assert!(fonts.has(b"MechNumbers") && fonts.has(b"Own"));
        }
    }
}
