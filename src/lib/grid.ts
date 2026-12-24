import { invoke } from "@tauri-apps/api/core";
import type { JobResult } from "./engine";
import type { SavedFile } from "./officeFile";

/** Typed wrappers over the commands of Grid (src-tauri/src/grid). Rows and columns count from 1, sheets from 0. */

export type Place = { sheet: number; row: number; column: number };
export type Range = Place & { height: number; width: number };
export type Toward = "left" | "right" | "up" | "down";

/** What a file has and a saved copy will not have. */
export type Lost =
  | "charts" | "pictures" | "pivots" | "macros" | "comments" | "tables" | "slicers" | "links"
  | "shapes" | "validation" | "filters" | "protection" | "sparklines"
  /** Only the values came in: an old, binary or OpenDocument file. */
  | "values";

export type SheetTab = { name: string; hidden: boolean; color: string | null };

/** The workbook around one of its sheets. Every change answers with it. */
export type SheetInfo = {
  sheets: SheetTab[];
  sheet: number;
  /** The last ones with something in them. 0 in an empty sheet. */
  rows: number;
  columns: number;
  /** `[first, last, pixels]` of those that are not standard. 0 is hidden. */
  widths: [number, number, number][];
  heights: [number, number, number][];
  frozenRows: number;
  frozenColumns: number;
  /** `[row, column, height, width]` */
  merges: [number, number, number, number][];
  lines: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** What the change was about. */
  select: Range | null;
};

/** `[width, style, colour]`. An empty colour is that of the text. */
export type Line = [number, "solid" | "dotted" | "dashed" | "double", string];

export type Look = {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  /** In points. 11 is normal. */
  size?: number;
  color?: string;
  fill?: string;
  align?: "left" | "center" | "right";
  upright?: "top" | "center";
  wrap?: boolean;
  /** Top, right, bottom, left. */
  borders?: [Line | null, Line | null, Line | null, Line | null];
};

export const NUMBER = 1;
/** TRUE, FALSE and errors. */
export const OTHER = 2;

/** `[column, text, index in looks, kind]`. Cells without a text and a look are left out. */
export type ShownCell = [number, string, number, number];
export type CellBlock = { looks: Look[]; rows: ShownCell[][] };

export type Picked = { content: string; look: Look; format: string; sum: number; count: number; numbers: number };

export type Lines = "all" | "outer" | "top" | "bottom" | "none";
type Span = { sheet: number; from: number; to: number };
type At = { sheet: number; at: number; count: number };

export type Edit =
  | { kind: "input"; cell: Place; text: string }
  | { kind: "clear" | "clearLook" | "merge" | "unmerge"; range: Range }
  | { kind: "look"; range: Range; what: string; value: string }
  | { kind: "borders"; range: Range; lines: Lines }
  | ({ kind: "insertRows" | "insertColumns" | "deleteRows" | "deleteColumns" } & At)
  | ({ kind: "widths" | "heights"; size: number } & Span)
  | ({ kind: "fitColumns" } & Span)
  | ({ kind: "hideRows" | "hideColumns"; hidden: boolean } & Span)
  | { kind: "freeze"; sheet: number; rows: number; columns: number }
  | { kind: "fill"; from: Range; to: Range }
  /** The first row in all others, or the first column. Unlike a fill, it never counts on. */
  | { kind: "repeat"; range: Range; right: boolean }
  | { kind: "sort"; range: Range; column: number; descending: boolean }
  | { kind: "addSheet" | "undo" | "redo" }
  | { kind: "renameSheet"; sheet: number; name: string }
  | { kind: "deleteSheet" | "duplicateSheet"; sheet: number }
  | { kind: "moveSheet"; sheet: number; to: number }
  | { kind: "hideSheet"; sheet: number; hidden: boolean };

export type PrintLayout = { sheet: number | null; letter: boolean; landscape: boolean; fit: boolean; lines: boolean };

/** `draft` is the id of a document with unsaved work. Without a path and a draft, it is a new one. */
export const openGrid = (book: string, path: string | null, draft: string | null) =>
  invoke<{ lost: Lost[]; info: SheetInfo }>("grid_open", { book, path, draft });
export const closeGrid = (book: string) => invoke<void>("grid_close", { book });
export const gridSheet = (book: string, sheet: number) => invoke<SheetInfo>("grid_sheet", { book, sheet });
export const gridCells = (book: string, range: Range) => invoke<CellBlock>("grid_cells", { book, range });
export const gridPick = (book: string, cell: Place, range: Range) => invoke<Picked>("grid_pick", { book, cell, range });
export const gridEdge = (book: string, from: Place, toward: Toward) => invoke<Place>("grid_edge", { book, from, toward });
export const gridFind = (book: string, text: string, from: Place, back: boolean) => invoke<Place | null>("grid_find", { book, text, from, back });
export const gridEdit = (book: string, edit: Edit) => invoke<SheetInfo>("grid_edit", { book, edit });
/** The text is for other programs. Rust keeps the formulas and looks for `gridPaste`. */
export const gridCopy = (book: string, range: Range, cut: boolean) => invoke<string>("grid_copy", { book, range, cut });
export const gridPaste = (book: string, range: Range, text: string, values: boolean) => invoke<SheetInfo>("grid_paste", { book, range, text, values });
export const saveGrid = (book: string, outPath: string, expected: string | null) => invoke<SavedFile>("grid_save", { book, outPath, expected });
export const draftGrid = (book: string, id: string) => invoke<void>("grid_draft", { book, id });
export const gridToCsv = (jobId: string, book: string, sheet: number, outPath: string) => invoke<JobResult>("grid_export_csv", { jobId, book, sheet, outPath });
export const gridToPdf = (jobId: string, book: string, title: string, layout: PrintLayout, outPath: string) =>
  invoke<JobResult>("grid_export_pdf", { jobId, book, title, layout, outPath });
