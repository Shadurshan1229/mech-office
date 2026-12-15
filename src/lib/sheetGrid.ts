/** Sizes and positions of the spreadsheet grid in MECH Office Preview. */

export const ROW_H = 26;
/** Browsers cannot scroll further than about 33 million pixels. Excel itself stops at 1,048,576 rows. */
export const MAX_ROWS = 1_200_000;
const CHAR_W = 7.3;
const CELL_PAD = 20;
const MIN_CHARS = 6;
const MAX_CHARS = 44;

/** 0 = A, 25 = Z, 26 = AA. */
export function columnName(index: number): string {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

/** Left edge of every column, and the right edge of the last one. `widths` is in characters. */
export function columnEdges(widths: number[]): number[] {
  const edges = [0];
  for (const chars of widths) {
    const width = Math.round(Math.min(Math.max(chars, MIN_CHARS), MAX_CHARS) * CHAR_W + CELL_PAD);
    edges.push(edges.at(-1)! + width);
  }
  return edges;
}

/** The column at a position. */
export function columnAt(edges: number[], x: number): number {
  let low = 0;
  let high = Math.max(edges.length - 2, 0);
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (edges[middle]! <= x) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** Blocks of `size` that cover `first` to `last`. */
export function blocks(first: number, last: number, size: number): number[] {
  const from = Math.floor(first / size);
  return Array.from({ length: Math.floor(last / size) - from + 1 }, (_, i) => from + i);
}
