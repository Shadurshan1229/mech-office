use pdfium_render::prelude::{PdfiumError, PdfiumInternalError};
use serde::{Serialize, Serializer, ser::SerializeStruct};

/// Every engine failure, with a message fit to show the user.
/// Serialised to the UI as `{ code, message }` (docs/spec/DATA_MODELS.md).
#[derive(Debug, thiserror::Error)]
pub enum EngineError {
    #[error("The PDF engine could not start: {0}")]
    EngineUnavailable(String),
    #[error("This file could not be found. It may have been moved or deleted.")]
    NotFound,
    #[error("MECH Office does not have permission to read this file.")]
    PermissionDenied,
    #[error("This PDF is password protected. Opening protected files is not supported yet.")]
    PasswordRequired,
    #[error("This file is damaged or is not a PDF.")]
    Damaged,
    #[error("This document is no longer open.")]
    DocumentClosed,
    #[error("Page {0} does not exist in this document.")]
    PageOutOfRange(u32),
    #[error("This page could not be displayed: {0}")]
    Render(String),
    #[error("A temporary file could not be written: {0}")]
    Cache(String),
    #[error("There are no pages to save.")]
    EmptyPlan,
    #[error("{0} is protected against changes by its author.")]
    Restricted(String),
    #[error("The author of {0} does not allow its content to be copied.")]
    CopyRestricted(String),
    #[error("{0} is damaged or is not a JPG or PNG image.")]
    NotAnImage(String),
    #[error("An image on page {0} cannot be read. Unselect it and try again.")]
    ImageUnreadable(u32),
    #[error("{0} is a HEIC photo. Those can only be read on a Mac.")]
    HeicUnsupported(String),
    #[error("Page {0} is too large for this resolution. Choose a lower one.")]
    TooLarge(u32),
    #[error("{0} changed on disk after it was opened. Close its tab and open it again.")]
    SourceChanged(String),
    #[error("The folder to save in does not exist any more.")]
    FolderMissing,
    #[error("MECH Office cannot save in this folder. Choose another one.")]
    FolderReadOnly,
    #[error("The disk is full.")]
    DiskFull,
    #[error("The new file could not be written: {0}")]
    Write(String),
    #[error(
        "The new file did not pass the final check, so nothing was saved. Your originals are unchanged."
    )]
    CheckFailed,
    #[error("This signature is not on this device any more.")]
    SignatureMissing,
    #[error("The signature could not be saved: {0}")]
    SignatureNotSaved(String),
    #[error("The signature could not be deleted: {0}")]
    SignatureNotRemoved(String),
    #[error("There is nothing to see in this picture.")]
    NoInk,
    #[error("{0} is damaged or is not a PNG or JPG image.")]
    NotAPicture(String),
    #[error("This spreadsheet is damaged or is not an Excel, OpenDocument or CSV file.")]
    SheetDamaged,
    #[error("This spreadsheet is password protected. Protected files cannot be previewed.")]
    SheetPassword,
    #[error("There are no sheets to show in this file.")]
    NoSheets,
    #[error("There is no text to show in this file.")]
    NotText,
    #[error(
        "This is an old PowerPoint file (.ppt), or it is protected with a password. Save it as .pptx without a password to open it here."
    )]
    SlidesOld,
    #[error("This presentation is damaged or is not a PowerPoint file.")]
    SlidesDamaged,
    #[error(
        "This is an old Word file (.doc), or it is protected with a password. Save it as .docx without a password to open it here."
    )]
    WordOld,
    #[error("This document is damaged or is not a Word file.")]
    WordDamaged,
    #[error("This file is too large to preview.")]
    PreviewTooLarge,
    #[error("This file is larger than 4 MB. That is too much for the editor.")]
    TextTooLarge,
    #[error("This file is protected against changes. Save it under another name.")]
    FileReadOnly,
    #[error("Another program changed this file after it was opened.")]
    FileChanged,
    /// What Grid says no to, such as sorting merged cells.
    #[error("{0}")]
    Refused(String),
    #[error("Cancelled.")]
    Cancelled,
}

impl EngineError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::EngineUnavailable(_) => "engine_unavailable",
            Self::NotFound => "not_found",
            Self::PermissionDenied => "permission_denied",
            Self::PasswordRequired => "password_required",
            Self::Damaged => "damaged",
            Self::DocumentClosed => "document_closed",
            Self::PageOutOfRange(_) => "page_out_of_range",
            Self::Render(_) => "render_failed",
            Self::Cache(_) => "cache_failed",
            Self::EmptyPlan => "empty_plan",
            Self::Restricted(_) => "restricted",
            Self::CopyRestricted(_) => "copy_restricted",
            Self::NotAnImage(_) => "not_an_image",
            Self::ImageUnreadable(_) => "image_unreadable",
            Self::HeicUnsupported(_) => "heic_unsupported",
            Self::TooLarge(_) => "too_large",
            Self::SourceChanged(_) => "source_changed",
            Self::FolderMissing => "folder_missing",
            Self::FolderReadOnly => "folder_read_only",
            Self::DiskFull => "disk_full",
            Self::Write(_) => "write_failed",
            Self::CheckFailed => "check_failed",
            Self::SignatureMissing => "signature_missing",
            Self::SignatureNotSaved(_) => "signature_not_saved",
            Self::SignatureNotRemoved(_) => "signature_not_removed",
            Self::NoInk => "no_ink",
            Self::NotAPicture(_) => "not_a_picture",
            Self::SheetDamaged => "sheet_damaged",
            Self::SheetPassword => "sheet_password",
            Self::NoSheets => "no_sheets",
            Self::NotText => "not_text",
            Self::SlidesOld => "slides_old",
            Self::SlidesDamaged => "slides_damaged",
            Self::WordOld => "word_old",
            Self::WordDamaged => "word_damaged",
            Self::PreviewTooLarge => "preview_too_large",
            Self::TextTooLarge => "text_too_large",
            Self::FileReadOnly => "file_read_only",
            Self::FileChanged => "file_changed",
            Self::Refused(_) => "refused",
            Self::Cancelled => "cancelled",
        }
    }

    /// For errors met while opening a file.
    pub fn from_open(e: PdfiumError) -> Self {
        match e {
            PdfiumError::IoError(io) => Self::from_file_io(io),
            PdfiumError::PdfiumLibraryInternalError(PdfiumInternalError::PasswordError) => {
                Self::PasswordRequired
            }
            _ => Self::Damaged,
        }
    }

    pub fn from_file_io(e: std::io::Error) -> Self {
        match e.kind() {
            std::io::ErrorKind::NotFound => Self::NotFound,
            std::io::ErrorKind::PermissionDenied => Self::PermissionDenied,
            _ => Self::Damaged,
        }
    }
}

impl Serialize for EngineError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut s = serializer.serialize_struct("EngineError", 2)?;
        s.serialize_field("code", self.code())?;
        s.serialize_field("message", &self.to_string())?;
        s.end()
    }
}
