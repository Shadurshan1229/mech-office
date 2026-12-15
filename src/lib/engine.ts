import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { CompressOptions } from "./compress";
import type { PageRef } from "./pagePlan";

/** Typed wrappers over the Rust commands (docs/spec/DATA_MODELS.md). The UI never reads PDF bytes. */

export type EngineError = { code: string; message: string };

export type OpenedPdf = {
  docId: string;
  pageCount: number;
  sizeBytes: number;
  encrypted: boolean;
  /** [width, height] per page in PDF points. */
  pageSizes: [number, number][];
};

type PageImage = { pngPath: string; widthPx: number; heightPx: number };
type ThumbReady = { docId: string; index: number; pngPath: string };

export function toEngineError(e: unknown): EngineError {
  if (e !== null && typeof e === "object" && "code" in e && "message" in e) return e as EngineError;
  return { code: "unknown", message: e instanceof Error ? e.message : String(e) };
}

export const openPdf = (path: string) => invoke<OpenedPdf>("open_pdf", { path });

/** `scale` is device pixels per PDF point. Resolves to a URL the webview can load. */
export async function renderPage(docId: string, index: number, scale: number): Promise<string> {
  const image = await invoke<PageImage>("render_page", { docId, index, scale });
  return convertFileSrc(image.pngPath);
}

export const renderThumbs = (docId: string, width: number) => invoke<void>("render_thumbs", { docId, width });

export const closePdf = (docId: string) => invoke<void>("close_pdf", { docId });

export const filesExist = (paths: string[]) => invoke<boolean[]>("files_exist", { paths });

export type WriteOptions = {
  keepBookmarksAndLinks: boolean;
  bookmarkPerFile: boolean;
  normalizeA4: boolean;
  keepAttachments: boolean;
};
/** Pages are 1-based and inclusive. */
export type SplitPart = { start: number; end: number; name: string };
/** `outputPaths` can differ from the requested name when that was taken. */
export type JobResult = { jobId: string; outputPaths: string[]; outputBytes: number; durationMs: number };
export type JobProgress = { jobId: string; progress: number; label: string };

export const writePagePlan = (jobId: string, pages: PageRef[], outPath: string, options: WriteOptions) =>
  invoke<JobResult>("write_page_plan", {
    jobId,
    pages: pages.map(({ sourceDocId, sourceIndex, rotation }) => ({ sourceDocId, sourceIndex, rotation })),
    outPath,
    options,
  });

export const splitPdf = (
  jobId: string,
  docId: string,
  parts: SplitPart[],
  outDir: string,
  newFolder: string | null,
  keepBookmarks: boolean,
) => invoke<JobResult>("split_pdf", { jobId, docId, parts, outDir, newFolder, keepBookmarks });

export type CompressEstimate = { estBytes: number; imageCount: number };

export const estimateCompress = (docId: string, options: CompressOptions) =>
  invoke<CompressEstimate>("estimate_compress", { docId, options });

/** Like `renderPage`, but shows the page as it will look after compression. */
export async function previewCompressed(
  docId: string,
  index: number,
  scale: number,
  options: CompressOptions,
): Promise<string> {
  const image = await invoke<PageImage>("preview_compressed", { docId, index, scale, options });
  return convertFileSrc(image.pngPath);
}

/** `outputPaths` is empty if a compressed copy would not have been smaller. */
export const compressPdf = (jobId: string, docId: string, options: CompressOptions, outPath: string) =>
  invoke<JobResult>("compress_pdf", { jobId, docId, options, outPath });

export const cancelJob = (jobId: string) => invoke<void>("cancel_job", { jobId });

export const onJobProgress = (handler: (progress: JobProgress) => void): Promise<UnlistenFn> =>
  listen<JobProgress>("job-progress", ({ payload }) => handler(payload));

export function onThumbReady(handler: (docId: string, index: number, url: string) => void): Promise<UnlistenFn> {
  return listen<ThumbReady>("thumb-ready", ({ payload }) =>
    handler(payload.docId, payload.index, convertFileSrc(payload.pngPath)),
  );
}
