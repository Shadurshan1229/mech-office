//! Files of Write, Grid and Deck (ADR-021). The file that was opened is never written to: the
//! first save makes a new file, and later ones update that new file.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Instant;

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager};

use crate::document;
use crate::engine::error::EngineError;
use crate::engine::output::{Pending, file_name};
use crate::jobs::JobResult;
use crate::markdown::{off_main, percent_decode, result, stamp};

const WORD: &[&str] = &["docx", "docm", "dotx"];
const SLIDES: &[&str] = &["pptx", "pptm", "ppsx"];
const SHEETS: &[&str] = &["xlsx"];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedFile {
    /// Can differ from what was asked for, when that name was taken.
    pub path: PathBuf,
    /// Changes whenever the file does.
    pub stamp: String,
    pub size_bytes: u64,
}

fn extension_of(path: &Path) -> Option<&'static str> {
    let ending = path.extension()?;
    [WORD, SLIDES, SHEETS]
        .into_iter()
        .flatten()
        .copied()
        .find(|known| ending.eq_ignore_ascii_case(known))
}

/// Writes a document. With `expected`, `to` is a file that this app made, and it is updated if it
/// still has that stamp. Without it, a new file is made and nothing is ever replaced.
pub fn save(
    to: &Path,
    expected: Option<&str>,
    fill: impl FnOnce(&mut dyn Write) -> Result<(), EngineError>,
) -> Result<SavedFile, EngineError> {
    let extension = extension_of(to).ok_or(EngineError::NotText)?;
    let folder = to.parent().ok_or(EngineError::FolderMissing)?;
    let name = to.file_name().ok_or(EngineError::FolderMissing)?;
    let update = expected.is_some() && to.exists();
    if update && expected != Some(stamp(to)?.as_str()) {
        return Err(EngineError::FileChanged);
    }
    let file = Pending::write(folder, |w| fill(w))?;
    let path = if update {
        file.replace(to)?;
        to.to_owned()
    } else {
        file.publish(&file_name(&name.to_string_lossy(), extension))?
    };
    Ok(SavedFile {
        stamp: stamp(&path)?,
        size_bytes: std::fs::metadata(&path)
            .map_err(EngineError::from_file_io)?
            .len(),
        path,
    })
}

/// Values that come beside the bytes of a call.
struct Call {
    bytes: Vec<u8>,
    headers: tauri::http::HeaderMap,
}

impl Call {
    fn new(request: &Request<'_>) -> Result<Self, EngineError> {
        let InvokeBody::Raw(bytes) = request.body() else {
            return Err(invalid());
        };
        Ok(Self {
            bytes: bytes.clone(),
            headers: request.headers().clone(),
        })
    }

    fn header(&self, name: &str) -> Option<String> {
        let value = self.headers.get(name)?.to_str().ok()?;
        Some(percent_decode(value))
    }
}

fn invalid() -> EngineError {
    EngineError::Write("the request is not valid".into())
}

fn write_all(w: &mut dyn Write, bytes: &[u8]) -> Result<(), EngineError> {
    w.write_all(bytes)
        .map_err(|e| EngineError::Write(e.to_string()))
}

/// The bytes of a Word or PowerPoint file. The window opens and draws them.
#[tauri::command]
pub async fn open_office(path: PathBuf) -> Result<Response, EngineError> {
    off_main(move || {
        let bytes = match extension_of(&path) {
            Some(e) if WORD.contains(&e) => document::read_word(&path)?,
            Some(e) if SLIDES.contains(&e) => document::read_slides(&path)?,
            _ => return Err(EngineError::NotText),
        };
        Ok(Response::new(bytes))
    })
    .await
}

#[tauri::command]
pub async fn save_office(request: Request<'_>) -> Result<SavedFile, EngineError> {
    let call = Call::new(&request)?;
    let to = PathBuf::from(call.header("out-path").ok_or_else(invalid)?);
    let expected = call.header("expected");
    off_main(move || {
        // An editor that fails must not leave a file that nobody can open.
        if !call.bytes.starts_with(b"PK") {
            return Err(EngineError::CheckFailed);
        }
        save(&to, expected.as_deref(), |w| write_all(w, &call.bytes))
    })
    .await
}

/// Writes an export that the window has made, such as Markdown or CSV text.
#[tauri::command]
pub async fn export_office(request: Request<'_>) -> Result<JobResult, EngineError> {
    let started = Instant::now();
    let call = Call::new(&request)?;
    let to = PathBuf::from(call.header("out-path").ok_or_else(invalid)?);
    let job_id = call.header("job-id").ok_or_else(invalid)?;
    off_main(move || {
        let extension = ["md", "csv"]
            .into_iter()
            .find(|known| {
                to.extension()
                    .is_some_and(|e| e.eq_ignore_ascii_case(known))
            })
            .ok_or(EngineError::NotText)?;
        let folder = to.parent().ok_or(EngineError::FolderMissing)?;
        let name = to.file_name().ok_or(EngineError::FolderMissing)?;
        let path = Pending::write(folder, |w| write_all(w, &call.bytes))?
            .publish(&file_name(&name.to_string_lossy(), extension))?;
        result(job_id, path, started)
    })
    .await
}

/// Unsaved work, kept for a crash, a power cut or an update.
pub fn draft_path(app: &AppHandle, id: &str) -> Result<PathBuf, EngineError> {
    let id = uuid::Uuid::parse_str(id).map_err(|_| invalid())?;
    let folder = app
        .path()
        .app_data_dir()
        .map_err(|e| EngineError::Write(e.to_string()))?
        .join("office-drafts");
    std::fs::create_dir_all(&folder).map_err(|e| EngineError::Write(e.to_string()))?;
    Ok(folder.join(id.to_string()))
}

pub fn write_draft(
    path: &Path,
    fill: impl FnOnce(&mut dyn Write) -> Result<(), EngineError>,
) -> Result<(), EngineError> {
    let folder = path.parent().ok_or(EngineError::FolderMissing)?;
    Pending::write(folder, |w| fill(w))?.replace(path)
}

#[tauri::command]
pub async fn write_office_draft(app: AppHandle, request: Request<'_>) -> Result<(), EngineError> {
    let call = Call::new(&request)?;
    let path = draft_path(&app, &call.header("id").ok_or_else(invalid)?)?;
    off_main(move || write_draft(&path, |w| write_all(w, &call.bytes))).await
}

#[tauri::command]
pub async fn read_office_draft(app: AppHandle, id: String) -> Result<Response, EngineError> {
    let path = draft_path(&app, &id)?;
    off_main(move || {
        let bytes = std::fs::read(&path).map_err(EngineError::from_file_io)?;
        Ok(Response::new(bytes))
    })
    .await
}

/// Removes the drafts of all other documents.
#[tauri::command]
pub async fn keep_office_drafts(app: AppHandle, ids: Vec<String>) -> Result<(), EngineError> {
    let any = draft_path(&app, &uuid::Uuid::nil().to_string())?;
    off_main(move || {
        let folder = any.parent().ok_or(EngineError::FolderMissing)?;
        for entry in std::fs::read_dir(folder)
            .map_err(EngineError::from_file_io)?
            .flatten()
        {
            let name = entry.file_name().to_string_lossy().into_owned();
            if !ids.contains(&name) {
                let _ = std::fs::remove_file(entry.path());
            }
        }
        Ok(())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(to: &Path, expected: Option<&str>, text: &str) -> Result<SavedFile, EngineError> {
        save(to, expected, |w| write_all(w, text.as_bytes()))
    }

    #[test]
    fn a_new_file_never_replaces_and_later_saves_update_it() {
        let dir = std::env::temp_dir().join(format!("mech-office-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let original = dir.join("a.docx");
        std::fs::write(&original, "original").unwrap();

        let copy = write(&original, None, "one").unwrap();
        assert_eq!(copy.path, dir.join("a (2).docx"));
        let again = write(&copy.path, Some(&copy.stamp), "three").unwrap();
        assert_eq!(again.path, copy.path);
        assert_eq!(std::fs::read(&copy.path).unwrap(), b"three");
        assert_eq!(std::fs::read(&original).unwrap(), b"original");

        std::fs::write(&copy.path, "somebody else").unwrap();
        let refused = write(&copy.path, Some(&again.stamp), "four");
        assert!(matches!(refused, Err(EngineError::FileChanged)));

        // Deleted in the meantime: it comes back.
        std::fs::remove_file(&copy.path).unwrap();
        let back = write(&copy.path, Some(&again.stamp), "five").unwrap();
        assert_eq!(back.path, copy.path);
        assert!(write(&dir.join("a.pdf"), None, "x").is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
