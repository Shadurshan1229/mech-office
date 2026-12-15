use std::collections::{HashMap, VecDeque};
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use super::error::EngineError;

/// Full-size page renders kept per document. Older ones are deleted.
const MAX_PAGES_PER_DOC: usize = 60;
const LOCK_FILE: &str = ".lock";

#[derive(Clone, Debug, PartialEq)]
pub struct RenderedPage {
    pub path: PathBuf,
    pub width_px: u32,
    pub height_px: u32,
}

#[derive(Default)]
struct DocEntry {
    pages: HashMap<String, RenderedPage>,
    /// Page keys, oldest first.
    order: VecDeque<String>,
}

/// Rendered PNGs on disk, in a private folder per running app. Holds images of the user's
/// documents, so it is deleted when a document closes, when the app exits, and (after a
/// crash) the next time the app starts.
pub struct RenderCache {
    dir: PathBuf,
    /// Held while the app runs, so another instance never clears a folder that is in use.
    _lock: File,
    docs: Mutex<HashMap<String, DocEntry>>,
}

impl RenderCache {
    pub fn create(root: &Path) -> Result<Self, EngineError> {
        let io = |e: std::io::Error| EngineError::Cache(e.to_string());
        fs::create_dir_all(root).map_err(io)?;
        remove_stale_sessions(root);
        let dir = root.join(uuid::Uuid::new_v4().to_string());
        fs::create_dir_all(&dir).map_err(io)?;
        let lock = File::create(dir.join(LOCK_FILE)).map_err(io)?;
        lock.lock().map_err(io)?;
        Ok(Self {
            dir,
            _lock: lock,
            docs: Mutex::default(),
        })
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    fn docs(&self) -> MutexGuard<'_, HashMap<String, DocEntry>> {
        self.docs.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn add_doc(&self, doc_id: &str) -> Result<(), EngineError> {
        fs::create_dir_all(self.dir.join(doc_id)).map_err(|e| EngineError::Cache(e.to_string()))?;
        self.docs().insert(doc_id.to_owned(), DocEntry::default());
        Ok(())
    }

    pub fn get(&self, doc_id: &str, key: &str) -> Option<RenderedPage> {
        let mut docs = self.docs();
        let entry = docs.get_mut(doc_id)?;
        let hit = entry.pages.get(key)?.clone();
        // Recently used pages move to the back so they are dropped last.
        if let Some(i) = entry.order.iter().position(|k| k == key) {
            entry.order.remove(i);
            entry.order.push_back(key.to_owned());
        }
        Some(hit)
    }

    /// Writes a PNG and records it. Thumbnails (`evictable: false`) stay until the document closes.
    pub fn put(
        &self,
        doc_id: &str,
        key: &str,
        image: &image::RgbImage,
        evictable: bool,
    ) -> Result<RenderedPage, EngineError> {
        let path = self.dir.join(doc_id).join(format!("{key}.png"));
        // Encoded to a unique name and renamed, so a half-written PNG is never served.
        let tmp = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
        let written = write_png(&tmp, image)
            .and_then(|()| fs::rename(&tmp, &path).map_err(|e| EngineError::Cache(e.to_string())));

        let mut docs = self.docs();
        // The document may have been closed while this page was encoding.
        let Some(entry) = docs.get_mut(doc_id) else {
            drop(docs);
            let _ = fs::remove_dir_all(self.dir.join(doc_id));
            return Err(EngineError::DocumentClosed);
        };
        if let Err(e) = written {
            let _ = fs::remove_file(&tmp);
            return Err(e);
        }
        let page = RenderedPage {
            path,
            width_px: image.width(),
            height_px: image.height(),
        };
        if evictable && entry.pages.insert(key.to_owned(), page.clone()).is_none() {
            entry.order.push_back(key.to_owned());
        }
        while entry.order.len() > MAX_PAGES_PER_DOC {
            if let Some(old) = entry.order.pop_front().and_then(|k| entry.pages.remove(&k)) {
                let _ = fs::remove_file(old.path);
            }
        }
        Ok(page)
    }

    pub fn remove_doc(&self, doc_id: &str) {
        self.docs().remove(doc_id);
        let _ = fs::remove_dir_all(self.dir.join(doc_id));
    }

    /// Removes everything. Called on app exit.
    pub fn clear(&self) {
        let ids: Vec<String> = self.docs().drain().map(|(id, _)| id).collect();
        for id in ids {
            let _ = fs::remove_dir_all(self.dir.join(id));
        }
        // If the OS refuses to delete the locked file, the empty folder goes on the next start.
        let _ = fs::remove_dir_all(&self.dir);
    }
}

fn write_png(path: &Path, image: &image::RgbImage) -> Result<(), EngineError> {
    use image::codecs::png::{CompressionType, FilterType, PngEncoder};
    use image::{ExtendedColorType, ImageEncoder};

    let file = File::create(path).map_err(|e| EngineError::Cache(e.to_string()))?;
    PngEncoder::new_with_quality(
        std::io::BufWriter::new(file),
        CompressionType::Fast,
        FilterType::Adaptive,
    )
    .write_image(
        image.as_raw(),
        image.width(),
        image.height(),
        ExtendedColorType::Rgb8,
    )
    .map_err(|e| EngineError::Cache(e.to_string()))
}

/// Deletes session folders whose app is no longer running (their lock is free).
fn remove_stale_sessions(root: &Path) {
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    for dir in entries.flatten().map(|e| e.path()).filter(|p| p.is_dir()) {
        let Ok(lock) = File::open(dir.join(LOCK_FILE)) else {
            continue;
        };
        if lock.try_lock().is_ok() {
            drop(lock);
            let _ = fs::remove_dir_all(&dir);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root() -> PathBuf {
        std::env::temp_dir().join(format!("mech-office-test-{}", uuid::Uuid::new_v4()))
    }

    #[test]
    fn keeps_live_sessions_and_removes_dead_ones() {
        let root = temp_root();
        let live = RenderCache::create(&root).unwrap();
        let dead = root.join("crashed");
        fs::create_dir_all(dead.join("doc")).unwrap();
        fs::write(dead.join("doc/p0.png"), b"page").unwrap();
        fs::write(dead.join(LOCK_FILE), b"").unwrap();

        let second = RenderCache::create(&root).unwrap();
        assert!(live.dir().exists(), "a running session was deleted");
        assert!(!dead.exists(), "a crashed session was left behind");
        drop((live, second));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn drops_oldest_pages_and_cleans_up_on_close() {
        let root = temp_root();
        let cache = RenderCache::create(&root).unwrap();
        cache.add_doc("d").unwrap();
        let img = image::RgbImage::new(4, 4);
        for i in 0..=MAX_PAGES_PER_DOC {
            cache.put("d", &format!("p{i}"), &img, true).unwrap();
        }
        assert!(cache.get("d", "p0").is_none());
        assert!(!cache.dir().join("d/p0.png").exists());
        assert!(cache.get("d", "p1").is_some());
        cache.remove_doc("d");
        assert!(!cache.dir().join("d").exists());
        assert!(matches!(
            cache.put("d", "late", &img, true),
            Err(EngineError::Cache(_) | EngineError::DocumentClosed)
        ));
        drop(cache);
        fs::remove_dir_all(root).unwrap();
    }
}
