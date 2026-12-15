mod commands;
mod engine;
mod jobs;
mod opened;
mod signatures;
mod updates;

use commands::EngineState;
use engine::Engine;
use opened::OpenedFiles;
use signatures::Library;
use tauri::{App, Manager, RunEvent, path::BaseDirectory};

/// Opens the signature folder and lets the webview show the pictures in it.
fn open_signatures(app: &App) -> tauri::Result<Library> {
    let library = Library::new(app.path().app_data_dir()?.join("signatures"));
    app.asset_protocol_scope()
        .allow_directory(library.dir(), false)?;
    Ok(library)
}

/// Starts the PDF engine and lets the webview read its render cache. With the signatures, that
/// is all it can read from disk.
fn start_engine(app: &App) -> Result<Engine, String> {
    let library_dir = app
        .path()
        .resolve("pdfium", BaseDirectory::Resource)
        .map_err(|e| e.to_string())?;
    let cache_root = app
        .path()
        .temp_dir()
        .map_err(|e| e.to_string())?
        .join("mech-office");
    let engine = Engine::start(&library_dir, &cache_root).map_err(|e| e.to_string())?;
    app.asset_protocol_scope()
        .allow_directory(engine.cache().dir(), true)
        .map_err(|e| e.to_string())?;
    Ok(engine)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // One window for all files. Not in dev, where it would hand over to the installed app.
    let builder = if cfg!(debug_assertions) {
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(|app, args, folder| {
            opened::show(app, opened::from_args(args, folder.as_ref()));
        }))
    };
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::FoundUpdate::default())
        .manage(jobs::JobRunner::default())
        .manage(OpenedFiles::default())
        .setup(|app| {
            let engine = start_engine(app);
            if let Err(e) = &engine {
                eprintln!("{e}");
            }
            app.manage(EngineState(engine));
            app.manage(open_signatures(app)?);
            if let Ok(folder) = std::env::current_dir() {
                app.state::<OpenedFiles>()
                    .add(opened::from_args(std::env::args(), &folder));
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::open_pdf,
            commands::render_page,
            commands::render_thumbs,
            commands::close_pdf,
            commands::files_exist,
            commands::write_page_plan,
            commands::split_pdf,
            commands::estimate_compress,
            commands::preview_compressed,
            commands::compress_pdf,
            commands::list_images,
            commands::preview_image,
            commands::export_images,
            commands::pages_to_images,
            commands::open_image,
            commands::images_to_pdf,
            commands::stamp_images,
            commands::list_signatures,
            commands::add_signature,
            commands::remove_signature,
            commands::import_signature,
            commands::cancel_job,
            opened::take_opened_files,
            updates::check_update,
            updates::install_update,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| match event {
            RunEvent::Exit => {
                if let Ok(engine) = &app.state::<EngineState>().0 {
                    engine.cache().clear();
                }
            }
            #[cfg(target_os = "macos")]
            RunEvent::Opened { urls } => {
                let paths = urls.iter().filter_map(|url| url.to_file_path().ok());
                opened::show(app, paths.collect());
            }
            _ => {}
        });
}
