import { invoke } from "@tauri-apps/api/core";
import type { JobResult } from "./engine";

/** Typed wrappers over the commands of the Markdown app (src-tauri/src/markdown.rs). */

/** `stamp` changes whenever the file does. */
export type MarkdownFile = { text: string; stamp: string };
/** In points, 72 to an inch. */
export type Sheet = { width: number; height: number; margin: number };

export const openMarkdown = (path: string) => invoke<MarkdownFile>("open_markdown", { path });
/** `expected` is the stamp from opening it. Fails with `file_changed` when the file has another one by now. */
export const saveMarkdown = (path: string, text: string, expected: string | null) =>
  invoke<string>("save_markdown", { path, text, expected });
export const markdownStamps = (paths: string[]) => invoke<(string | null)[]>("markdown_stamps", { paths });
export const markdownPicture = (file: string, address: string) => invoke<string | null>("markdown_picture", { file, address });
export const markdownPictureBytes = (file: string, address: string) =>
  invoke<ArrayBuffer>("markdown_picture_bytes", { file, address });
/** The address of a picture as the document writes it. Null on another drive. */
export const markdownRelative = (file: string, picture: string) => invoke<string | null>("markdown_relative", { file, picture });

export const exportDocument = (jobId: string, outPath: string, bytes: Uint8Array) =>
  invoke<JobResult>("export_document", bytes, { headers: { "job-id": jobId, "out-path": encodeURIComponent(outPath) } });
export const exportMarkdownPdf = (
  jobId: string,
  content: { title: string; html: string },
  sheet: Sheet,
  pageNumbers: boolean,
  outPath: string,
) => invoke<JobResult>("export_markdown_pdf", { jobId, content, sheet, pageNumbers, outPath });
