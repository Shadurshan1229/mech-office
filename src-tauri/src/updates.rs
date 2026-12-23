//! New versions from the GitHub releases page (ADR-012). The only network code in the app.
//! Nothing about the user or their files is sent: it downloads one small public file, and the
//! installer after the user clicks Update. The UI has no network access of its own.

use std::sync::Mutex;
use std::time::Duration;

use semver::Version;
use serde::Serialize;
use tauri::{AppHandle, Emitter, State, Url};
use tauri_plugin_updater::{Update, UpdaterExt};

const PROGRESS_EVENT: &str = "update-progress";
const CHECK_TIMEOUT: Duration = Duration::from_secs(20);
/// Always names the newest test version (ADR-020). The release workflow keeps it up to date.
const TEST_VERSIONS: &str =
    "https://github.com/Shadurshan1229/mech-office/releases/download/test/latest.json";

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

/// What one address offers. `None` asks the usual one, from tauri.conf.json.
async fn look(app: &AppHandle, address: Option<&str>) -> Result<Option<Update>, String> {
    let failed = |e: &dyn std::fmt::Display| format!("Could not check for updates: {e}");
    let mut builder = app.updater_builder().timeout(CHECK_TIMEOUT);
    if let Some(address) = address {
        let url = Url::parse(address).map_err(|e| failed(&e))?;
        builder = builder.endpoints(vec![url]).map_err(|e| failed(&e))?;
    }
    let updater = builder.build().map_err(|e| failed(&e))?;
    updater.check().await.map_err(|e| failed(&e))
}

/// True when `test` is higher than `usual`. A final version is higher than its own test versions.
fn is_newer(test: &str, usual: &str) -> bool {
    match (Version::parse(test), Version::parse(usual)) {
        (Ok(test), Ok(usual)) => test > usual,
        _ => false,
    }
}

/// The newer release, or nothing when this is the latest. With `test_versions`, the higher one of the
/// newest test version and the newest release.
#[tauri::command]
pub async fn check_update(
    app: AppHandle,
    found: State<'_, FoundUpdate>,
    test_versions: bool,
) -> Result<Option<NewVersion>, String> {
    // There may be no test version at all, so a failure there says nothing.
    let test = match test_versions {
        true => look(&app, Some(TEST_VERSIONS)).await.ok().flatten(),
        false => None,
    };
    let update = match (look(&app, None).await, test) {
        (Ok(Some(usual)), Some(test)) if !is_newer(&test.version, &usual.version) => Some(usual),
        (_, Some(test)) => Some(test),
        (usual, None) => usual?,
    };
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_final_version_wins_over_its_test_versions() {
        assert!(is_newer("0.5.0-beta.1", "0.4.1"));
        assert!(is_newer("0.5.0-beta.10", "0.5.0-beta.9"));
        assert!(!is_newer("0.5.0-beta.2", "0.5.0"));
        assert!(!is_newer("0.4.1", "0.4.1"));
        assert!(!is_newer("nonsense", "0.4.1"));
    }
}
