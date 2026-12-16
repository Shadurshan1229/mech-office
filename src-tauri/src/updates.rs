//! New versions from the GitHub releases page (ADR-012). The only network code in the app.
//! Nothing about the user or their files is sent: it downloads one small public file, and the
//! installer after the user clicks Update. The UI has no network access of its own.

use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Update, UpdaterExt};

const PROGRESS_EVENT: &str = "update-progress";
const CHECK_TIMEOUT: Duration = Duration::from_secs(20);

/// The version found by the last check, kept until the user installs it.
#[derive(Default)]
pub struct FoundUpdate(Mutex<Option<Update>>);

impl FoundUpdate {
    fn set(&self, update: Option<Update>) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = update;
    }

    fn get(&self) -> Option<Update> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
}

/// 0 to 1, or nothing when the server does not say how large the download is.
#[derive(Clone, Serialize)]
struct Progress(Option<f64>);

/// What the window shows about a newer release.
#[derive(Serialize)]
pub struct NewVersion {
    version: String,
    notes: Option<String>,
}

/// The newer release, or nothing when this is the latest.
#[tauri::command]
pub async fn check_update(
    app: AppHandle,
    found: State<'_, FoundUpdate>,
) -> Result<Option<NewVersion>, String> {
    let updater = app
        .updater_builder()
        .timeout(CHECK_TIMEOUT)
        .build()
        .map_err(|e| format!("Could not check for updates: {e}"))?;
    let update = updater
        .check()
        .await
        .map_err(|e| format!("Could not check for updates: {e}"))?;
    let news = update.as_ref().map(|u| NewVersion {
        version: u.version.clone(),
        notes: u.body.clone(),
    });
    found.set(update);
    Ok(news)
}

/// Downloads the new version, checks its signature, installs it and starts it.
#[tauri::command]
pub async fn install_update(app: AppHandle, found: State<'_, FoundUpdate>) -> Result<(), String> {
    let update = found
        .get()
        .ok_or("Check for updates again, then install.")?;
    let mut done = 0_usize;
    let installer = update
        .download(
            |chunk, total| {
                done += chunk;
                let part = total.filter(|t| *t > 0).map(|t| done as f64 / t as f64);
                let _ = app.emit(PROGRESS_EVENT, Progress(part));
            },
            || {},
        )
        .await
        .map_err(|e| format!("The update was not installed: {e}"))?;
    update
        .install(installer)
        .map_err(|e| format!("The update was not installed: {e}"))?;
    // Windows never gets here: its installer closes this app and starts the new one. The page
    // previews it leaves behind are deleted on the next start.
    app.restart()
}
