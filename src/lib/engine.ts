import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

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

export function onThumbReady(handler: (docId: string, index: number, url: string) => void): Promise<UnlistenFn> {
  return listen<ThumbReady>("thumb-ready", ({ payload }) =>
    handler(payload.docId, payload.index, convertFileSrc(payload.pngPath)),
  );
}
