mod commands;
mod document;
mod engine;
mod grid;
mod jobs;
mod markdown;
mod office;
mod opened;
mod print;
mod sheets;
mod signatures;
mod updates;
mod windows;

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use commands::EngineState;
use engine::Engine;
use opened::OpenedFiles;
use sheets::Tables;
use signatures::Library;
use tauri::{App, Manager, RunEvent, WindowEvent, path::BaseDirectory};
use windows::Previews;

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

/// Set once the first window has been chosen. Files that arrive earlier wait in `OpenedFiles`.
#[derive(Default)]
struct Started(AtomicBool);

/// How long macOS gets to say which file was double-clicked, before the app itself opens.
const FILE_EVENT_WAIT: Duration =
    Duration::from_millis(if cfg!(target_os = "macos") { 200 } else { 0 });

/// Opens a preview when the app was started by a file, so the rest never has to load.
fn show_first_window(app: &App) {
    if let Ok(folder) = std::env::current_dir() {
        app.state::<OpenedFiles>()
            .add(opened::from_args(std::env::args(), &folder));
    }
    let app = app.handle().clone();
    std::thread::spawn(move || {
        let files = app.state::<OpenedFiles>();
        if files.is_empty() {
            std::thread::sleep(FILE_EVENT_WAIT);
        }
        app.state::<Started>().0.store(true, Ordering::Release);
        windows::open(&app, files.take());
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // One window for all files. Not in dev, where it would hand over to the installed app.
    let builder = if cfg!(debug_assertions) {
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(|app, args, folder| {
            windows::open_soon(app, opened::from_args(args, folder.as_ref()));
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
        .manage(Previews::default())
        .manage(Tables::default())
        .manage(grid::Workbooks::default())
        .manage(print::Prints::default())
        .manage(Started::default())
        .setup(|app| {
            let engine = start_engine(app);
            if let Err(e) = &engine {
                eprintln!("{e}");
            }
            app.manage(EngineState(engine));
            app.manage(open_signatures(app)?);
            show_first_window(app);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::open_pdf,
            commands::render_page,
            commands::render_thumbs,
            commands::page_links,
            commands::open_link,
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
            windows::open_previews,
            windows::preview_file,
            windows::open_in_office,
            windows::preview_text,
            windows::preview_slides,
            windows::preview_word,
            windows::preview_picture,
            windows::open_table,
            windows::table_size,
            windows::table_cells,
            markdown::open_markdown,
            markdown::save_markdown,
            markdown::markdown_stamps,
            markdown::markdown_picture,
            markdown::markdown_picture_bytes,
            markdown::markdown_relative,
            markdown::export_document,
            markdown::export_markdown_pdf,
            office::open_office,
            office::save_office,
            office::export_office,
            office::export_pages_pdf,
            office::write_office_draft,
            office::read_office_draft,
            office::keep_office_drafts,
            grid::grid_open,
            grid::grid_close,
            grid::grid_sheet,
            grid::grid_cells,
            grid::grid_pick,
            grid::grid_edge,
            grid::grid_find,
            grid::grid_edit,
            grid::grid_copy,
            grid::grid_paste,
            grid::grid_save,
            grid::grid_draft,
            grid::grid_export_csv,
            grid::grid_export_pdf,
            print::print_content,
            print::print_ready,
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
            RunEvent::WindowEvent {
                label,
                event: WindowEvent::Destroyed,
                ..
            } => windows::closed(app, &label),
            #[cfg(target_os = "macos")]
            RunEvent::Opened { urls } => {
                let paths = urls.iter().filter_map(|url| url.to_file_path().ok());
                if app.state::<Started>().0.load(Ordering::Acquire) {
                    windows::open_soon(app, paths.collect());
                } else {
                    app.state::<OpenedFiles>().add(paths);
                }
            }
            // A click on the Dock icon while only previews are open, or nothing.
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => windows::open_soon(app, Vec::new()),
            _ => {}
        });
}
