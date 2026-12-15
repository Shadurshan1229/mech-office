//! Files the system asks the app to open: "Open with" and double clicks (Phase 7).
//!
//! Windows passes them as arguments and starts the app again for each one. macOS sends an event,
//! often before the window is ready. Both end up in one list that the window empties.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use tauri::{AppHandle, Emitter, Manager, State};

use crate::windows;

/// Told to the window when the list has something new.
const EVENT: &str = "files-opened";

#[derive(Default)]
pub struct OpenedFiles(Mutex<Vec<PathBuf>>);

impl OpenedFiles {
    pub fn add(&self, paths: impl IntoIterator<Item = PathBuf>) {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .extend(paths);
    }

    pub fn is_empty(&self) -> bool {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .is_empty()
    }

    pub fn take(&self) -> Vec<PathBuf> {
        std::mem::take(&mut self.0.lock().unwrap_or_else(PoisonError::into_inner))
    }
}

/// The files among the arguments. The first one is the app itself.
pub fn from_args(args: impl IntoIterator<Item = String>, folder: &Path) -> Vec<PathBuf> {
    args.into_iter()
        .skip(1)
        .map(|arg| folder.join(arg))
        .filter(|path| path.is_file())
        .collect()
}

/// Passes files to the app's own window and brings it to the front. A window that is only starting
/// takes them from the list by itself.
pub fn show(app: &AppHandle, paths: Vec<PathBuf>) {
    app.state::<OpenedFiles>().add(paths);
    if let Err(e) = windows::show_main(app) {
        eprintln!("{e}");
    }
    tell(app);
}

pub fn tell(app: &AppHandle) {
    let _ = app.emit_to(windows::MAIN, EVENT, ());
}

/// Files that are not open yet. Each one is handed over once.
#[tauri::command]
pub fn take_opened_files(opened: State<OpenedFiles>) -> Vec<PathBuf> {
    opened.take()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_files_count_as_arguments() {
        let folder = Path::new(env!("CARGO_MANIFEST_DIR"));
        let full = folder.join("Cargo.toml").to_string_lossy().into_owned();
        let args = [
            "app.exe",
            "--flag",
            "Cargo.toml",
            "src",
            "missing.pdf",
            &full,
        ];
        let found = from_args(args.map(String::from), folder);
        assert_eq!(
            found,
            [folder.join("Cargo.toml"), folder.join("Cargo.toml")]
        );

        let opened = OpenedFiles::default();
        opened.add(found);
        assert_eq!(opened.take().len(), 2);
        assert!(opened.take().is_empty(), "each file is opened once");
    }
}
