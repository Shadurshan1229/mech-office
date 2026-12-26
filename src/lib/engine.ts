import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { CompressOptions } from "./compress";
import type { ImageFormat, ImageInfo, PageSetup } from "./images";
import type { PageRef, Rotation } from "./pagePlan";
import type { Stamp } from "./sign";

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

/** `area` is left, top, width and height as parts of the page. Leads to an address or to a page (0-based). */
export type PageLink = { area: [number, number, number, number]; address: string | null; page: number | null };
export const pageLinks = (docId: string, index: number) => invoke<PageLink[]>("page_links", { docId, index });

/** Opens a web or mail address in the user's own program. Ask first: `askLink` in `store/ui.ts`. */
export const openLink = (address: string) => invoke<void>("open_link", { address });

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

export const listImages = (docId: string) => invoke<ImageInfo[]>("list_images", { docId });

/** `side` is the longest side in pixels. Resolves to a URL the webview can load. */
export async function previewImage(docId: string, id: number, side: number): Promise<string> {
  const image = await invoke<PageImage>("preview_image", { docId, id, side });
  return convertFileSrc(image.pngPath);
}

/** `{ext}` in a name becomes the file type, which depends on the image when `format` is "original". */
export const exportImages = (
  jobId: string,
  docId: string,
  images: { id: number; name: string }[],
  format: ImageFormat,
  outDir: string,
  newFolder: string | null,
) => invoke<JobResult>("export_images", { jobId, docId, images, format, outDir, newFolder });

/** `index` is 0-based. */
export const pagesToImages = (
  jobId: string,
  docId: string,
  pages: { index: number; name: string }[],
  format: "png" | "jpg",
  dpi: number,
  outDir: string,
  newFolder: string | null,
) => invoke<JobResult>("pages_to_images", { jobId, docId, pages, format, dpi, outDir, newFolder });

export async function openImage(path: string, side: number) {
  const { previewPath, ...image } = await invoke<{
    widthPx: number;
    heightPx: number;
    sizeBytes: number;
    previewPath: string;
  }>("open_image", { path, side });
  return { ...image, url: convertFileSrc(previewPath) };
}

export const imagesToPdf = (
  jobId: string,
  images: { path: string; rotation: Rotation }[],
  setup: PageSetup,
  outPath: string,
) => invoke<JobResult>("images_to_pdf", { jobId, images, setup, outPath });

export type SignatureKind = "drawn" | "typed" | "imported";
export type Signature = {
  id: string;
  name: string;
  kind: SignatureKind;
  widthPx: number;
  heightPx: number;
  createdAt: string;
  /** For showing it. The picture itself stays in the app data folder. */
  url: string;
};
type StoredSignature = Omit<Signature, "url"> & { pngPath: string };

const withUrl = ({ pngPath, ...signature }: StoredSignature): Signature => ({ ...signature, url: convertFileSrc(pngPath) });

/** Newest first. */
export const listSignatures = async () => (await invoke<StoredSignature[]>("list_signatures")).map(withUrl);

export const addSignature = async (name: string, kind: SignatureKind, png: Uint8Array) =>
  withUrl(
    await invoke<StoredSignature>("add_signature", {
      name,
      kind,
      createdAt: new Date().toISOString(),
      png: Array.from(png),
    }),
  );

export const removeSignature = (id: string) => invoke<void>("remove_signature", { id });

/** `opaque` tells that the file has a background of its own. Nothing is saved yet. */
export async function importSignature(path: string, clearBackground: boolean) {
  const { png, opaque } = await invoke<{ png: number[]; opaque: boolean }>("import_signature", { path, clearBackground });
  return { png: new Uint8Array(png), opaque };
}

/** A saved signature by its id, or a finished PNG. */
export type StampImage = { signature: string } | { png: number[] };

export const stampImages = (
  jobId: string,
  docId: string,
  images: StampImage[],
  stamps: Stamp[],
  flatten: boolean,
  outPath: string,
) => invoke<JobResult>("stamp_images", { jobId, docId, images, stamps, flatten, outPath });

/** Files the system asked the app to open ("Open with"). Each one is returned once. */
/** Shows files in preview windows of their own. */
export const openPreviews = (paths: string[]) => invoke<void>("open_previews", { paths });

export const takeOpenedFiles = () => invoke<string[]>("take_opened_files");

export const cancelJob = (jobId: string) => invoke<void>("cancel_job", { jobId });

export const onJobProgress = (handler: (progress: JobProgress) => void): Promise<UnlistenFn> =>
  listen<JobProgress>("job-progress", ({ payload }) => handler(payload));

export function onThumbReady(handler: (docId: string, index: number, url: string) => void): Promise<UnlistenFn> {
  return listen<ThumbReady>("thumb-ready", ({ payload }) =>
    handler(payload.docId, payload.index, convertFileSrc(payload.pngPath)),
  );
}
