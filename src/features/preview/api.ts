import { invoke } from "@tauri-apps/api/core";

/** Typed wrappers over the preview commands (src-tauri/src/windows.rs). Each works on its own window's file. */

export type PreviewFile = { path: string; kind: "pdf" | "table" | "image"; sizeBytes: number };
export type TableInfo = { sheets: string[]; sizeBytes: number };
/** `widths` is the longest text per column, in characters. */
export type SheetSize = { rows: number; columns: number; widths: number[] };
/** Text and flags: 1 is a number, 2 is bold. */
export type CellText = [text: string, flags: number];

export const previewFile = () => invoke<PreviewFile>("preview_file");
export const openInOffice = () => invoke<void>("open_in_office");
export const openTable = () => invoke<TableInfo>("open_table");
export const tableSize = (sheet: number) => invoke<SheetSize>("table_size", { sheet });
export const tableCells = (sheet: number, row: number, rows: number, column: number, columns: number) =>
  invoke<CellText[][]>("table_cells", { sheet, row, rows, column, columns });
