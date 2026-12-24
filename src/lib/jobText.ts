import type { Job, JobTool } from "../store/job";
import { fileName } from "./format";
import { folderOf } from "./outputName";

const DONE: Record<JobTool, string> = {
  merge: "Merged",
  organize: "Saved",
  "extract-pages": "Extracted",
  split: "Split",
  compress: "Compressed",
  sign: "Signed",
  "extract-images": "Exported",
  "pdf-to-images": "Saved as images",
  "images-to-pdf": "PDF ready",
  markdown: "Exported",
  copy: "Saved as a new file",
  office: "Exported",
};

/** Headline of a finished job. Only compress can finish without a file. */
export const doneTitle = (job: Job): string => (job.outputPaths.length > 0 ? DONE[job.tool] : "Already small");

/** "Q4 pack.pdf", or "4 files in Q4 pack - images". */
export function savedAs(paths: string[]): string {
  const first = paths[0];
  if (first === undefined) return "Nothing was saved. Keep using the original.";
  return paths.length === 1 ? fileName(first) : `${paths.length} files in ${fileName(folderOf(first))}`;
}
