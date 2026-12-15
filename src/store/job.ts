import { create } from "zustand";
import { cancelJob, onJobProgress, toEngineError, type JobResult } from "../lib/engine";

export type JobTool = "merge" | "organize" | "extract-pages" | "split";

/** The running or last finished tool operation (DATA_MODELS.md). One at a time. */
export type Job = {
  jobId: string;
  tool: JobTool;
  /** The tab it was started from. */
  docId: string;
  status: "running" | "done" | "failed" | "cancelled";
  progress: number;
  label: string;
  outputPaths: string[];
  durationMs: number;
  error: string | null;
};

type JobState = {
  job: Job | null;
  /** Runs one operation. Resolves to its result, or null if it failed, was cancelled or could not start. */
  run: (tool: JobTool, docId: string, work: (jobId: string) => Promise<JobResult>) => Promise<JobResult | null>;
  cancel: () => void;
  dismiss: () => void;
};

export const useJob = create<JobState>((set, get) => ({
  job: null,

  run: async (tool, docId, work) => {
    if (get().job?.status === "running") return null;
    const jobId = crypto.randomUUID();
    const job: Job = {
      jobId,
      tool,
      docId,
      status: "running",
      progress: 0,
      label: "Starting",
      outputPaths: [],
      durationMs: 0,
      error: null,
    };
    set({ job });
    try {
      const result = await work(jobId);
      set({ job: { ...job, status: "done", progress: 1, outputPaths: result.outputPaths, durationMs: result.durationMs } });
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
