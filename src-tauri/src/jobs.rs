//! Job runner: runs a long tool operation off the UI thread and reports progress.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Instant;

use serde::Serialize;

use crate::engine::error::EngineError;

pub const PROGRESS_EVENT: &str = "job-progress";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobProgress {
    pub job_id: String,
    /// 0 to 1.
    pub progress: f32,
    pub label: String,
}

/// What a finished job returns to the UI (a subset of `Job` in DATA_MODELS.md).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobResult {
    pub job_id: String,
    pub output_paths: Vec<PathBuf>,
    /// Size of all outputs together.
    pub output_bytes: u64,
    pub duration_ms: u64,
}

/// Handed to the running operation: report progress, and stop early when cancelled.
pub struct JobContext {
    job_id: String,
    cancelled: Arc<AtomicBool>,
    emit: Arc<dyn Fn(JobProgress) + Send + Sync>,
}

impl JobContext {
    /// Reports progress. Returns `Err(Cancelled)` once the user has cancelled, so `?` stops the job.
    pub fn progress(&self, done: f32, label: &str) -> Result<(), EngineError> {
        if self.cancelled.load(Ordering::Relaxed) {
            return Err(EngineError::Cancelled);
        }
        (self.emit)(JobProgress {
            job_id: self.job_id.clone(),
            progress: done.clamp(0.0, 1.0),
            label: label.to_owned(),
        });
        Ok(())
    }
}

#[derive(Default)]
pub struct JobRunner {
    running: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl JobRunner {
    fn running(&self) -> std::sync::MutexGuard<'_, HashMap<String, Arc<AtomicBool>>> {
        self.running.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Runs `work` on a blocking thread. `job_id` comes from the UI, so it can show and cancel
    /// the job before the first progress event arrives.
    pub async fn run<F>(
        &self,
        job_id: String,
        emit: impl Fn(JobProgress) + Send + Sync + 'static,
        work: F,
    ) -> Result<JobResult, EngineError>
    where
        F: FnOnce(&JobContext) -> Result<Vec<PathBuf>, EngineError> + Send + 'static,
    {
        let cancelled = Arc::new(AtomicBool::new(false));
        self.running()
            .insert(job_id.clone(), Arc::clone(&cancelled));
        let ctx = JobContext {
            job_id: job_id.clone(),
            cancelled,
            emit: Arc::new(emit),
        };
        let start = Instant::now();
        let result = tokio::task::spawn_blocking(move || {
            ctx.progress(0.0, "Starting")?;
            let paths = work(&ctx)?;
            (ctx.emit)(JobProgress {
                job_id: ctx.job_id.clone(),
                progress: 1.0,
                label: "Done".into(),
            });
            Ok(paths)
        })
        .await
        .map_err(|e| EngineError::EngineUnavailable(e.to_string()));
        self.running().remove(&job_id);
        let output_paths = result??;
        let sizes = output_paths
            .iter()
            .filter_map(|p| std::fs::metadata(p).ok());
        Ok(JobResult {
            job_id,
            output_bytes: sizes.map(|m| m.len()).sum(),
            output_paths,
            duration_ms: start.elapsed().as_millis() as u64,
        })
    }

    pub fn cancel(&self, job_id: &str) {
        if let Some(flag) = self.running().get(job_id) {
            flag.store(true, Ordering::Relaxed);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn block_on<F: std::future::Future>(f: F) -> F::Output {
        tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap()
            .block_on(f)
    }

    #[test]
    fn reports_progress_in_order_and_returns_outputs() {
        let seen = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&seen);
        let runner = JobRunner::default();
        let result = block_on(runner.run(
            "j1".into(),
            move |p| sink.lock().unwrap().push(p.progress),
            |ctx| {
                ctx.progress(0.5, "Halfway")?;
                Ok(vec![PathBuf::from("out.pdf")])
            },
        ))
        .unwrap();
        assert_eq!(result.output_paths, [PathBuf::from("out.pdf")]);
        assert_eq!(*seen.lock().unwrap(), [0.0, 0.5, 1.0]);
        assert!(runner.running().is_empty());
    }

    #[test]
    fn cancel_stops_the_job_at_its_next_progress_report() {
        let runner = Arc::new(JobRunner::default());
        let inner = Arc::clone(&runner);
        let result = block_on(runner.run(
            "j2".into(),
            |_| {},
            move |ctx| {
                inner.cancel("j2");
                ctx.progress(0.5, "Never shown")?;
                Ok(vec![])
            },
        ));
        assert!(matches!(result, Err(EngineError::Cancelled)));
        assert!(runner.running().is_empty());
    }
}
