//! Text, Markdown, code, PowerPoint and Word files for the preview window. Read only.
//! The window formats and draws them. It gets the content of its own file and no path to others.

use std::io::Read;
use std::path::{Component, Path, PathBuf};

use serde::Serialize;

use crate::engine::error::EngineError;
use crate::sheets::decode;

/// More text than this is cut off. Nobody reads it in a preview, and it would be slow.
const MAX_TEXT: usize = 4 * 1024 * 1024;
const MAX_OFFICE: u64 = 300 * 1024 * 1024;

/// How zip files start (.pptx, .docx), and how old Office files and protected ones start.
const ZIP: &[u8] = b"PK";
const OLD_OFFICE: &[u8] = &[0xD0, 0xCF, 0x11, 0xE0];

#[derive(Debug, Serialize)]
pub struct TextFile {
    text: String,
    /// The file goes on after this.
    cut: bool,
}

impl TextFile {
    pub fn into_parts(self) -> (String, bool) {
        (self.text, self.cut)
    }
}

/// A character cannot be split. Without this, one at the cut would make all of it look like old Windows text.
fn whole_characters(bytes: &[u8]) -> &[u8] {
    match std::str::from_utf8(bytes) {
        Err(e) if e.error_len().is_none() => &bytes[..e.valid_up_to()],
        _ => bytes,
    }
}

fn read_text_up_to(path: &Path, limit: usize) -> Result<TextFile, EngineError> {
    let file = std::fs::File::open(path).map_err(EngineError::from_file_io)?;
    let mut bytes = Vec::new();
    file.take(limit as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(EngineError::from_file_io)?;
    let cut = bytes.len() > limit;
    bytes.truncate(limit);
    let marked = encoding_rs::Encoding::for_bom(&bytes).is_some();
    if !marked && bytes.iter().take(8192).any(|b| *b == 0) {
        return Err(EngineError::NotText);
    }
    let whole = if cut {
        whole_characters(&bytes)
    } else {
        &bytes
    };
    Ok(TextFile {
        text: decode(whole).into_owned(),
        cut,
    })
}

pub fn read_text(path: &Path) -> Result<TextFile, EngineError> {
    read_text_up_to(path, MAX_TEXT)
}

/// A PowerPoint or Word file as it is. The errors say what is wrong with one that is old, or no such file.
fn read_office(
    path: &Path,
    old: EngineError,
    damaged: EngineError,
) -> Result<Vec<u8>, EngineError> {
    let size = std::fs::metadata(path)
        .map_err(EngineError::from_file_io)?
        .len();
    if size > MAX_OFFICE {
        return Err(EngineError::PreviewTooLarge);
    }
    let bytes = std::fs::read(path).map_err(EngineError::from_file_io)?;
    if bytes.starts_with(OLD_OFFICE) {
        Err(old)
    } else if !bytes.starts_with(ZIP) {
        Err(damaged)
    } else {
        Ok(bytes)
    }
}

pub fn read_slides(path: &Path) -> Result<Vec<u8>, EngineError> {
    read_office(path, EngineError::SlidesOld, EngineError::SlidesDamaged)
}

pub fn read_word(path: &Path) -> Result<Vec<u8>, EngineError> {
    read_office(path, EngineError::WordOld, EngineError::WordDamaged)
}

/// A picture next to a Markdown file. Only relative addresses count: a full one could
/// point to a server on the network, and looking for it would tell that server who reads the file.
pub fn beside(file: &Path, address: &str) -> Option<PathBuf> {
    let address = Path::new(address);
    let relative = address.components().all(|c| {
        matches!(
            c,
            Component::Normal(_) | Component::CurDir | Component::ParentDir
        )
    });
    let path = file.parent()?.join(address);
    (relative && path.is_file()).then_some(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(name: &str, bytes: &[u8]) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mech-document-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(name);
        std::fs::write(&path, bytes).unwrap();
        path
    }

    #[test]
    fn reads_text_in_common_encodings() {
        let read = |bytes: &[u8]| read_text(&file("a.txt", bytes)).unwrap().text;
        assert_eq!(read("Grüße".as_bytes()), "Grüße");
        assert_eq!(read(b"\xEF\xBB\xBFhi"), "hi");
        assert_eq!(read(b"\xFF\xFEh\0i\0"), "hi");
        assert_eq!(read(b"Gr\xFC\xDFe"), "Grüße");
        assert_eq!(read(b""), "");
    }

    #[test]
    fn cuts_long_text_between_characters() {
        let path = file("a.txt", "aüü".as_bytes());
        let cut = read_text_up_to(&path, 4).unwrap();
        assert_eq!((cut.text.as_str(), cut.cut), ("aü", true));
        assert!(!read_text_up_to(&path, 5).unwrap().cut);
    }

    #[test]
    fn refuses_what_is_not_text() {
        let path = file("video.ts", b"G\0\x01\x02");
        assert!(matches!(read_text(&path), Err(EngineError::NotText)));
        let missing = read_text(Path::new("no-such-file.txt"));
        assert!(matches!(missing, Err(EngineError::NotFound)));
    }

    #[test]
    fn tells_old_and_damaged_slides_apart() {
        let read = |bytes: &[u8]| read_slides(&file("a.pptx", bytes));
        assert!(read(b"PK\x03\x04").is_ok());
        assert!(matches!(
            read(&[0xD0, 0xCF, 0x11, 0xE0, 0xA1]),
            Err(EngineError::SlidesOld)
        ));
        assert!(matches!(read(b"hello"), Err(EngineError::SlidesDamaged)));
        let word = read_word(&file("a.docx", &[0xD0, 0xCF, 0x11, 0xE0]));
        assert!(matches!(word, Err(EngineError::WordOld)));
    }

    #[test]
    fn finds_only_pictures_beside_the_file() {
        let note = file("note.md", b"");
        let picture = note.with_file_name("a.png");
        std::fs::write(&picture, b"x").unwrap();
        assert!(beside(&note, "a.png").is_some());
        assert!(beside(&note, "./a.png").is_some());
        assert!(beside(&note, "b.png").is_none());
        assert!(beside(&note, &picture.to_string_lossy()).is_none());
        assert!(beside(&note, r"\\server\share\a.png").is_none());
        assert!(beside(&note, "//server/share/a.png").is_none());
    }
}
