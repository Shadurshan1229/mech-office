import { create } from "zustand";
import { cancelJob, onJobProgress, toEngineError, type JobResult } from "../lib/engine";

export type JobTool = "merge" | "organize" | "extract-pages" | "split" | "compress" | "sign" | "extract-images" | "images-to-pdf" | "pdf-to-images" | "markdown" | "copy" | "office";

/** The running or last finished tool operation (DATA_MODELS.md). One at a time. */
export type Job = {
  jobId: string;
  tool: JobTool;
  /** The tab it was started from. */
  docId: string;
  status: "running" | "done" | "failed" | "cancelled";
  progress: number;
  label: string;
  /** Size of the original. Only set by compress. */
  inputBytes: number;
  /** Empty when compressing would not have made the file smaller. */
  outputPaths: string[];
  outputBytes: number;
  durationMs: number;
  finishedAt: Date | null;
  error: string | null;
};

type JobState = {
  job: Job | null;
  /** Runs one operation. Resolves to its result, or null if it failed, was cancelled or could not start. */
  run: (
    tool: JobTool,
    docId: string,
    work: (jobId: string) => Promise<JobResult>,
    inputBytes?: number,
  ) => Promise<JobResult | null>;
  cancel: () => void;
  dismiss: () => void;
};

export const useJob = create<JobState>((set, get) => ({
  job: null,

  run: async (tool, docId, work, inputBytes = 0) => {
    if (get().job?.status === "running") return null;
    const jobId = crypto.randomUUID();
    const job: Job = {
      jobId,
      tool,
      docId,
      status: "running",
      progress: 0,
      label: "Starting",
      inputBytes,
      outputPaths: [],
      outputBytes: 0,
      durationMs: 0,
      finishedAt: null,
      error: null,
    };
    set({ job });
    try {
      const result = await work(jobId);
      const { outputPaths, outputBytes, durationMs } = result;
      set({
        job: { ...job, status: "done", progress: 1, outputPaths, outputBytes, durationMs, finishedAt: new Date() },
      });
      return result;
    } catch (e) {
      const { code, message } = toEngineError(e);
      set({ job: { ...job, status: code === "cancelled" ? "cancelled" : "failed", error: message } });
      return null;
    }
  },

  cancel: () => {
    const { job } = get();
    if (job?.status === "running") cancelJob(job.jobId).catch(() => {});
  },

  dismiss: () => {
    if (get().job?.status !== "running") set({ job: null });
  },
}));

/** Call once at startup. */
export function listenForProgress(): void {
  onJobProgress(({ jobId, progress, label }) => {
    const { job } = useJob.getState();
    if (job?.jobId === jobId && job.status === "running") useJob.setState({ job: { ...job, progress, label } });
  }).catch(() => {
    /* not running inside Tauri */
  });
}
