import { invoke } from "@tauri-apps/api/core";

/** Typed wrappers over the preview commands (src-tauri/src/windows.rs). Each works on its own window's file. */

export type PreviewFile = { path: string; kind: "pdf" | "table" | "image" | "slides" | "word" | "markdown" | "code"; sizeBytes: number };
export type TableInfo = { sheets: string[]; sizeBytes: number };
/** `widths` is the longest text per column, in characters. */
export type SheetSize = { rows: number; columns: number; widths: number[] };
/** Text and flags: 1 is a number, 2 is bold. */
export type CellText = [text: string, flags: number];

export const previewFile = () => invoke<PreviewFile>("preview_file");
export const openInOffice = () => invoke<void>("open_in_office");
/** `cut` says that the file is longer than what came. */
export type TextFile = { text: string; cut: boolean };

export const previewText = () => invoke<TextFile>("preview_text");
export const previewSlides = () => invoke<ArrayBuffer>("preview_slides");
export const previewWord = () => invoke<ArrayBuffer>("preview_word");
/** Where a picture of a Markdown file is, or null. */
export const previewPicture = (address: string) => invoke<string | null>("preview_picture", { address });
export const openTable = () => invoke<TableInfo>("open_table");
export const tableSize = (sheet: number) => invoke<SheetSize>("table_size", { sheet });
export const tableCells = (sheet: number, row: number, rows: number, column: number, columns: number) =>
  invoke<CellText[][]>("table_cells", { sheet, row, rows, column, columns });
