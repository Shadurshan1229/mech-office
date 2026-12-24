import { ArrowDownAZ, ArrowUpAZ, ClipboardPaste, Copy, Eraser, Scissors, Trash2 } from "lucide-react";
import type { Lines, Range } from "../../lib/grid";
import { LAST_COLUMN, LAST_ROW } from "../../lib/gridMath";
import { MOD_LABEL } from "../../shell/platform";
import type { MenuEntry } from "../office/Menu";
import type { Grid } from "./gridStore";

const count = (n: number, one: string): string => (n === 1 ? one : `${n} ${one}s`);

/** Insert, delete, hide and show for the rows and columns of the selection. */
export function lineEntries(grid: Grid, what: { rows: boolean; columns: boolean }): MenuEntry[] {
  const { sheet, row, column, height, width } = grid.range();
  const entries: MenuEntry[] = [];
  if (what.rows) {
    const rows = count(height, "row");
    entries.push(
      { label: `Insert ${rows} above`, run: () => void grid.run({ kind: "insertRows", sheet, at: row, count: height }) },
      { label: `Insert ${rows} below`, run: () => void grid.run({ kind: "insertRows", sheet, at: row + height, count: height }) },
      { label: `Delete ${rows}`, icon: Trash2, run: () => void grid.run({ kind: "deleteRows", sheet, at: row, count: height }) },
    );
  }
  if (what.rows && what.columns) entries.push("line");
  if (what.columns) {
    const columns = count(width, "column");
    entries.push(
      { label: `Insert ${columns} left`, run: () => void grid.run({ kind: "insertColumns", sheet, at: column, count: width }) },
      { label: `Insert ${columns} right`, run: () => void grid.run({ kind: "insertColumns", sheet, at: column + width, count: width }) },
      { label: `Delete ${columns}`, icon: Trash2, run: () => void grid.run({ kind: "deleteColumns", sheet, at: column, count: width }) },
    );
  }
  return entries;
}

export function hideEntries(grid: Grid, rows: boolean): MenuEntry[] {
  const { sheet, row, column, height, width } = grid.range();
  const from = rows ? row : column;
  const to = from + (rows ? height : width) - 1;
  const kind = rows ? "hideRows" : "hideColumns";
  const name = rows ? "rows" : "columns";
  const last = rows ? LAST_ROW : LAST_COLUMN;
  // The hidden ones beside the selection come back too.
  return [
    { label: `Hide ${name}`, disabled: from === 1 && to === last, run: () => void grid.run({ kind, sheet, from, to, hidden: true }) },
    { label: `Show hidden ${name}`, run: () => void grid.run({ kind, sheet, from: Math.max(from - 1, 1), to: Math.min(to + 1, last), hidden: false }) },
  ];
}

export const sort = (grid: Grid, descending: boolean): void => void grid.run({ kind: "sort", range: grid.range(), column: grid.active().column, descending }, true);

export function sortEntries(grid: Grid): MenuEntry[] {
  return [
    { label: "Sort A to Z, 1 to 9", icon: ArrowDownAZ, run: () => sort(grid, false) },
    { label: "Sort Z to A, 9 to 1", icon: ArrowUpAZ, run: () => sort(grid, true) },
  ];
}

export const borders = (grid: Grid, lines: Lines): void => void grid.run({ kind: "borders", range: grid.range(), lines });

/** Right click on a cell, or on the name of a row or a column. */
export function cellEntries(grid: Grid, part: string): MenuEntry[] {
  const range: Range = grid.range();
  const rows = range.width === LAST_COLUMN;
  const columns = range.height === LAST_ROW;
  const line = part.startsWith("row") || part.startsWith("column");
  return [
    { label: "Cut", icon: Scissors, hint: `${MOD_LABEL} X`, run: () => grid.copy(true) },
    { label: "Copy", icon: Copy, hint: `${MOD_LABEL} C`, run: () => grid.copy(false) },
    { label: "Paste", icon: ClipboardPaste, hint: `${MOD_LABEL} V`, run: () => void grid.pasteFromMenu(false) },
    { label: "Paste values only", run: () => void grid.pasteFromMenu(true) },
    "line",
    ...(rows && columns ? [] : [...lineEntries(grid, { rows: !columns, columns: !rows }), "line" as const]),
    ...(line && !(rows && columns) ? [...hideEntries(grid, rows), "line" as const] : []),
    ...(rows ? [] : [...sortEntries(grid), "line" as const]),
    { label: "Clear contents", icon: Eraser, hint: "DEL", run: () => void grid.run({ kind: "clear", range }) },
    { label: "Clear formatting", run: () => void grid.run({ kind: "clearLook", range }) },
  ];
}
