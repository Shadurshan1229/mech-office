//! Where results go. Existing files are never replaced (ADR-004): a taken name gets ` (2)`.

use std::fs::{self, File, OpenOptions};
use std::io::{BufWriter, ErrorKind, Write};
use std::path::{Path, PathBuf};

use super::error::EngineError;

/// Makes a file name valid on both Windows and macOS.
pub fn clean_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '-',
            c if c.is_control() => '-',
            c => c,
        })
        .collect();
    let cleaned = cleaned.trim().trim_end_matches(['.', ' ']);
    let stem = cleaned.split('.').next().unwrap_or_default().trim_end();
    let reserved = ["CON", "PRN", "AUX", "NUL"]
        .iter()
        .any(|r| stem.eq_ignore_ascii_case(r))
        || (stem.len() == 4
            && stem.is_char_boundary(3)
            && (stem[..3].eq_ignore_ascii_case("COM") || stem[..3].eq_ignore_ascii_case("LPT"))
            && stem.ends_with(|c: char| c.is_ascii_digit()));
    match cleaned {
        "" => "Untitled".to_owned(),
        c if reserved => format!("_{c}"),
        c => c.to_owned(),
    }
}

/// Clean file name that ends in `.pdf`.
pub fn pdf_name(name: &str) -> String {
    file_name(name, "pdf")
}

/// Clean file name with this extension. `{ext}` in the name stands for it too.
pub fn file_name(name: &str, ext: &str) -> String {
    let name = name.trim().replace("{ext}", ext);
    let stem = match name.rsplit_once('.') {
        Some((stem, end)) if end.eq_ignore_ascii_case(ext) => stem,
        _ => &name,
    };
    format!("{}.{ext}", clean_name(stem))
}

fn numbered(name: &str, n: u32) -> String {
    match (n, name.rsplit_once('.')) {
        (1, _) => name.to_owned(),
        (
            _,
            Some((
                stem,
                ext @ ("pdf" | "png" | "jpg" | "jp2" | "j2k" | "docx" | "docm" | "dotx" | "pptx"
                | "pptm" | "ppsx" | "xlsx" | "csv" | "md" | "html"),
            )),
        ) => {
            format!("{stem} ({n}).{ext}")
        }
        _ => format!("{name} ({n})"),
    }
}

fn write_error(e: std::io::Error) -> EngineError {
    match e.kind() {
        ErrorKind::NotFound => EngineError::FolderMissing,
        ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem => EngineError::FolderReadOnly,
        ErrorKind::StorageFull => EngineError::DiskFull,
        _ => EngineError::Write(e.to_string()),
    }
}

/// Creates a new folder, numbering the name if it is taken.
pub fn new_folder(parent: &Path, name: &str) -> Result<PathBuf, EngineError> {
    let name = clean_name(name);
    for n in 1..10_000 {
        let path = parent.join(numbered(&name, n));
        match fs::create_dir(&path) {
            Ok(()) => return Ok(path),
            Err(e) if e.kind() == ErrorKind::AlreadyExists => {}
            Err(e) => return Err(write_error(e)),
        }
    }
    Err(EngineError::Write("no free folder name".into()))
}

/// A result being written next to its final place. Dropped without `publish`, it leaves nothing.
pub struct Pending {
    tmp: PathBuf,
}

impl Pending {
    pub fn write(
        folder: &Path,
        fill: impl FnOnce(&mut BufWriter<File>) -> Result<(), EngineError>,
    ) -> Result<Self, EngineError> {
        let tmp = folder.join(format!(".mech-{}.tmp", uuid::Uuid::new_v4()));
        let file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)
            .map_err(write_error)?;
        let pending = Self { tmp };
        let mut writer = BufWriter::new(file);
        fill(&mut writer)?;
        writer.flush().map_err(write_error)?;
        writer.get_ref().sync_all().map_err(write_error)?;
        Ok(pending)
    }

    pub fn path(&self) -> &Path {
        &self.tmp
    }

    /// Puts the finished file in place of `path`. Only for a document that the user saves (ADR-017).
    pub fn replace(self, path: &Path) -> Result<(), EngineError> {
        if let Ok(old) = fs::metadata(path) {
            if old.permissions().readonly() {
                return Err(EngineError::FileReadOnly);
            }
            let _ = fs::set_permissions(&self.tmp, old.permissions());
        }
        fs::rename(&self.tmp, path).map_err(write_error)
    }

    /// Moves the finished file to `name`, or the next free numbered name.
    pub fn publish(self, name: &str) -> Result<PathBuf, EngineError> {
        let folder = self.tmp.parent().ok_or(EngineError::FolderMissing)?;
        for n in 1..10_000 {
            let path = folder.join(numbered(name, n));
            // Claim the name with an empty file first. A plain rename would silently replace
            // a file that appeared in the meantime.
            match OpenOptions::new().write(true).create_new(true).open(&path) {
                Ok(_) => {}
                Err(e) if e.kind() == ErrorKind::AlreadyExists => continue,
                // Windows reports a folder with that name as "access denied".
                Err(_) if path.is_dir() => continue,
                Err(e) => return Err(write_error(e)),
            }
            return match fs::rename(&self.tmp, &path) {
                Ok(()) => Ok(path),
                Err(e) => {
                    let _ = fs::remove_file(&path);
                    Err(write_error(e))
                }
            };
        }
        Err(EngineError::Write("no free file name".into()))
    }
}

/// Several files made by one job. Dropped without `finish`, it takes back all it wrote.
pub struct Batch {
    folder: PathBuf,
    created: bool,
    written: Vec<PathBuf>,
}

impl Batch {
    /// Writes into `out_dir`, or into a new folder inside it.
    pub fn new(out_dir: &Path, new_folder_name: Option<&str>) -> Result<Self, EngineError> {
        Ok(Self {
            folder: match new_folder_name {
                Some(name) => new_folder(out_dir, name)?,
                None => out_dir.to_owned(),
            },
            created: new_folder_name.is_some(),
            written: Vec::new(),
        })
    }

    pub fn folder(&self) -> &Path {
        &self.folder
    }

    pub fn publish(&mut self, file: Pending, name: &str) -> Result<(), EngineError> {
        self.written.push(file.publish(name)?);
        Ok(())
    }

    /// Writes one finished file.
    pub fn add(&mut self, name: &str, bytes: &[u8]) -> Result<(), EngineError> {
        let file = Pending::write(&self.folder, |w| w.write_all(bytes).map_err(write_error))?;
        self.publish(file, name)
    }

    pub fn finish(mut self) -> Vec<PathBuf> {
        self.created = false;
        std::mem::take(&mut self.written)
    }
}

impl Drop for Batch {
    fn drop(&mut self) {
        for path in &self.written {
            let _ = fs::remove_file(path);
        }
        if self.created {
            // Only succeeds if empty, so nothing the user put there is lost.
            let _ = fs::remove_dir(&self.folder);
        }
    }
}

impl Drop for Pending {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.tmp);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_safe_on_both_systems() {
        assert_eq!(pdf_name("Q4 pack + receipts"), "Q4 pack + receipts.pdf");
        assert_eq!(pdf_name(" a/b:c?.PDF "), "a-b-c-.pdf");
        assert_eq!(pdf_name("con.pdf"), "_con.pdf");
        assert_eq!(pdf_name("LPT1"), "_LPT1.pdf");
        assert_eq!(pdf_name("../../x"), "..-..-x.pdf");
        assert_eq!(pdf_name("  "), "Untitled.pdf");
        assert_eq!(pdf_name("ரசீது.pdf"), "ரசீது.pdf");
        assert_eq!(pdf_name("v1.2 final"), "v1.2 final.pdf");
        assert_eq!(file_name("02-03.{ext}", "jpg"), "02-03.jpg");
        assert_eq!(file_name("logo.png", "jpg"), "logo.png.jpg");
    }

    #[test]
    fn never_replaces_and_leaves_nothing_behind_on_failure() {
        let dir = std::env::temp_dir().join(format!("mech-out-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("a.pdf"), b"original").unwrap();
        let make = || {
            Pending::write(&dir, |w| {
                w.write_all(b"new")
                    .map_err(|e| EngineError::Write(e.to_string()))
            })
        };
        assert_eq!(
            make().unwrap().publish("a.pdf").unwrap(),
            dir.join("a (2).pdf")
        );
        assert_eq!(
            make().unwrap().publish("a.pdf").unwrap(),
            dir.join("a (3).pdf")
        );
        assert_eq!(fs::read(dir.join("a.pdf")).unwrap(), b"original");

        assert!(Pending::write(&dir, |_| Err(EngineError::Cancelled)).is_err());
        drop(make().unwrap());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 3);

        let mut batch = Batch::new(&dir, Some("batch")).unwrap();
        batch.add("1.png", b"x").unwrap();
        batch.add("1.png", b"y").unwrap();
        assert!(dir.join("batch/1 (2).png").exists());
        drop(batch);
        assert!(!dir.join("batch").exists(), "a stopped job leaves nothing");

        assert_eq!(new_folder(&dir, "parts").unwrap(), dir.join("parts"));
        assert_eq!(new_folder(&dir, "parts").unwrap(), dir.join("parts (2)"));
        fs::remove_dir_all(dir).unwrap();
    }
}
