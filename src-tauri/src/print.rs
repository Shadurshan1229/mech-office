//! Turns a page of the app into a PDF with the system's own web view (ADR-017).
//! The page is loaded in a window that nobody sees, printed to a file, and closed again.

use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tokio::sync::oneshot;

use crate::engine::error::EngineError;

const PRINT: &str = "print-";
/// Long documents need time, but a page that never answers must not block the app for ever.
const PATIENCE: Duration = Duration::from_secs(120);

/// In points: 72 to an inch.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sheet {
    pub width: f64,
    pub height: f64,
    pub margin: f64,
}

/// What the hidden page shows. The main window has cleaned it already.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Content {
    pub title: String,
    pub html: String,
    /// The style sheet that finished pages need: "word", "slides" or "grid". Markdown has none.
    pub look: Option<String>,
}

struct Job {
    content: Content,
    ready: Option<oneshot::Sender<()>>,
}

#[derive(Default)]
pub struct Prints {
    jobs: Mutex<HashMap<String, Job>>,
    next: AtomicU32,
}

impl Prints {
    fn jobs(&self) -> MutexGuard<'_, HashMap<String, Job>> {
        self.jobs.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// For the hidden page: what to show.
#[tauri::command]
pub fn print_content(window: WebviewWindow, prints: State<Prints>) -> Option<Content> {
    let jobs = prints.jobs();
    jobs.get(window.label()).map(|job| job.content.clone())
}

/// For the hidden page: fonts and pictures are there.
#[tauri::command]
pub fn print_ready(window: WebviewWindow, prints: State<Prints>) {
    let sender = prints
        .jobs()
        .get_mut(window.label())
        .and_then(|job| job.ready.take());
    if let Some(sender) = sender {
        let _ = sender.send(());
    }
}

fn failed(reason: impl ToString) -> EngineError {
    EngineError::Write(reason.to_string())
}

/// Prints to `to`, which must not exist yet.
pub async fn to_pdf(
    app: &AppHandle,
    content: Content,
    sheet: Sheet,
    to: &Path,
) -> Result<(), EngineError> {
    let prints = app.state::<Prints>();
    let label = format!("{PRINT}{}", prints.next.fetch_add(1, Ordering::Relaxed));
    let (ready, is_ready) = oneshot::channel();
    let job = Job {
        content,
        ready: Some(ready),
    };
    prints.jobs().insert(label.clone(), job);

    let result = async {
        let window = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("print.html".into()))
            .title("MECH Office")
            .inner_size(sheet.width, sheet.height)
            .visible(false)
            .focused(false)
            .skip_taskbar(true)
            .build()
            .map_err(failed)?;
        let printed = async {
            wait(is_ready).await?;
            let (done, is_done) = oneshot::channel();
            let to = to.to_owned();
            window
                .with_webview(move |webview| system::print(&webview, sheet, &to, done))
                .map_err(failed)?;
            wait(is_done).await?.map_err(failed)
        }
        .await;
        let _ = window.destroy();
        printed
    }
    .await;
    prints.jobs().remove(&label);
    result
}

async fn wait<T>(answer: oneshot::Receiver<T>) -> Result<T, EngineError> {
    tokio::time::timeout(PATIENCE, answer)
        .await
        .map_err(|_| failed("the page took too long"))?
        .map_err(|_| failed("the page was closed"))
}

type Done = oneshot::Sender<Result<(), String>>;

#[cfg(windows)]
mod system {
    use std::path::Path;

    use tauri::webview::PlatformWebview;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_7, ICoreWebView2Environment6,
    };
    use webview2_com::PrintToPdfCompletedHandler;
    use windows_core::{HSTRING, Interface, Result};

    use super::{Done, Sheet};

    pub fn print(webview: &PlatformWebview, sheet: Sheet, to: &Path, done: Done) {
        // The answer comes from one of two places, whichever is first.
        let done = std::sync::Arc::new(std::sync::Mutex::new(Some(done)));
        let answer = {
            let done = done.clone();
            move |result| {
                if let Some(done) = done.lock().ok().and_then(|mut d| d.take()) {
                    let _ = done.send(result);
                }
            }
        };
        if let Err(e) = start(webview, sheet, to, answer.clone()) {
            answer(Err(e.message()));
        }
    }

    fn start(
        webview: &PlatformWebview,
        sheet: Sheet,
        to: &Path,
        answer: impl Fn(std::result::Result<(), String>) + 'static,
    ) -> Result<()> {
        let inches = |points: f64| points / 72.0;
        // SAFETY: calls into WebView2, on its own thread, with objects that it gave us.
        unsafe {
            let page: ICoreWebView2_7 = webview.controller().CoreWebView2()?.cast()?;
            let environment: ICoreWebView2Environment6 = webview.environment().cast()?;
            let settings = environment.CreatePrintSettings()?;
            settings.SetPageWidth(inches(sheet.width))?;
            settings.SetPageHeight(inches(sheet.height))?;
            settings.SetMarginTop(inches(sheet.margin))?;
            settings.SetMarginBottom(inches(sheet.margin))?;
            settings.SetMarginLeft(inches(sheet.margin))?;
            settings.SetMarginRight(inches(sheet.margin))?;
            settings.SetShouldPrintBackgrounds(true)?;
            settings.SetShouldPrintHeaderAndFooter(false)?;
            let handler = PrintToPdfCompletedHandler::create(Box::new(move |result, worked| {
                answer(match result {
                    Ok(()) if worked => Ok(()),
                    Ok(()) => Err("the page could not be printed".into()),
                    Err(e) => Err(e.message()),
                });
                Ok(())
            }));
            page.PrintToPdf(&HSTRING::from(to), &settings, &handler)
        }
    }
}

#[cfg(target_os = "macos")]
mod system {
    use std::cell::RefCell;
    use std::ffi::c_void;
    use std::path::Path;

    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, Bool};
    use objc2::{DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send, sel};
    use objc2_app_kit::{
        NSPrintInfo, NSPrintJobSavingURL, NSPrintOperation, NSPrintSaveJob,
        NSPrintingPaginationMode, NSWindow,
    };
    use objc2_foundation::{NSObject, NSPoint, NSRect, NSSize, NSURL};
    use objc2_web_kit::WKWebView;
    use tauri::webview::PlatformWebview;

    use super::{Done, Sheet};

    struct Answer {
        done: RefCell<Option<Done>>,
        /// Nobody else keeps this object while the system prints.
        me: RefCell<Option<Retained<Finished>>>,
    }

    define_class!(
        // SAFETY: NSObject has no rules for subclasses, and there is no Drop.
        #[unsafe(super(NSObject))]
        #[thread_kind = MainThreadOnly]
        #[ivars = Answer]
        struct Finished;

        impl Finished {
            #[unsafe(method(printed:success:context:))]
            fn printed(&self, _operation: &NSPrintOperation, success: Bool, _context: *mut c_void) {
                if let Some(done) = self.ivars().done.take() {
                    let _ = done.send(if success.as_bool() {
                        Ok(())
                    } else {
                        Err("the page could not be printed".into())
                    });
                }
                self.ivars().me.take();
            }
        }
    );

    impl Finished {
        fn new(mtm: MainThreadMarker, done: Done) -> Retained<Self> {
            let this = Self::alloc(mtm).set_ivars(Answer {
                done: RefCell::new(Some(done)),
                me: RefCell::new(None),
            });
            // SAFETY: plain init of NSObject.
            let this: Retained<Self> = unsafe { msg_send![super(this), init] };
            this.ivars().me.replace(Some(this.clone()));
            this
        }
    }

    pub fn print(webview: &PlatformWebview, sheet: Sheet, to: &Path, done: Done) {
        let (Some(mtm), Some(url)) = (MainThreadMarker::new(), NSURL::from_file_path(to)) else {
            let _ = done.send(Err("the file address is not valid".into()));
            return;
        };
        // SAFETY: Tauri runs this on the main thread, and both objects live as long as the window.
        let (view, window) = unsafe {
            (
                &*webview.inner().cast::<WKWebView>(),
                &*webview.ns_window().cast::<NSWindow>(),
            )
        };
        let info = NSPrintInfo::new();
        info.setPaperSize(NSSize::new(sheet.width, sheet.height));
        info.setTopMargin(sheet.margin);
        info.setBottomMargin(sheet.margin);
        info.setLeftMargin(sheet.margin);
        info.setRightMargin(sheet.margin);
        info.setHorizontallyCentered(false);
        info.setVerticallyCentered(false);
        info.setHorizontalPagination(NSPrintingPaginationMode::Fit);
        info.setVerticalPagination(NSPrintingPaginationMode::Automatic);
        // SAFETY: the key wants an NSURL, and gets one. The operation only starts printing here.
        unsafe {
            info.setJobDisposition(NSPrintSaveJob);
            let dictionary = info.dictionary();
            let _: () = msg_send![&dictionary, setObject: &*url, forKey: NSPrintJobSavingURL];
            let operation = view.printOperationWithPrintInfo(&info);
            operation.setShowsPrintPanel(false);
            operation.setShowsProgressPanel(false);
            // Without a size, the result is empty pages.
            if let Some(paper) = operation.view() {
                paper.setFrame(NSRect::new(
                    NSPoint::ZERO,
                    NSSize::new(sheet.width, sheet.height),
                ));
            }
            let finished = Finished::new(mtm, done);
            let delegate: &AnyObject = &finished;
            operation.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
                window,
                Some(delegate),
                Some(sel!(printed:success:context:)),
                std::ptr::null_mut(),
            );
        }
    }
}
