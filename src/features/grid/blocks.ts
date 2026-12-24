import { useEffect, useReducer, useRef } from "react";
import { gridCells, type CellBlock, type ShownCell } from "../../lib/grid";
import { LAST_COLUMN, LAST_ROW } from "../../lib/gridMath";
import { useGridState } from "./gridStore";

/** Cells are asked for and drawn in blocks of this size. */
export const BLOCK_ROWS = 25;
export const BLOCK_COLUMNS = 10;
/** Blocks out of view that are kept, for scrolling back. */
const KEPT = 300;

/** Of blocks, both ends included. */
export type Span = [from: number, to: number];
export const blockOf = (index: number, size: number): number => Math.floor((index - 1) / size);
export const key = (row: number, column: number): string => `${row}:${column}`;

type Kept = { version: number; block: CellBlock };
export type Blocks = Map<string, Kept>;

/**
 * The cells in view. After a change the old ones stay until the new ones are there,
 * so nothing blinks.
 */
export function useBlocks(wanted: string): Blocks {
  const book = useGridState((s) => s.book);
  const sheet = useGridState((s) => s.info?.sheet ?? 0);
  const version = useGridState((s) => s.version);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const store = useRef<{ sheet: number; blocks: Blocks; asked: Map<string, number> }>(null);
  if (store.current?.sheet !== sheet) store.current = { sheet, blocks: new Map(), asked: new Map() };
  const { blocks, asked } = store.current;

  useEffect(() => {
    if (version === 0) return;
    const names = wanted.split(" ");
    let left = 0;
    let due = false;
    const drawSoon = () => {
      // Answers come one by one. They are drawn together.
      if (due) return;
      due = true;
      requestAnimationFrame(() => {
        due = false;
        redraw();
      });
    };
    for (const name of names) {
      if (asked.get(name) === version) continue;
      asked.set(name, version);
      left++;
      const [r, c] = name.split(":").map(Number) as [number, number];
      const row = r * BLOCK_ROWS + 1;
      const column = c * BLOCK_COLUMNS + 1;
      const range = { sheet, row, column, height: Math.min(BLOCK_ROWS, LAST_ROW - row + 1), width: Math.min(BLOCK_COLUMNS, LAST_COLUMN - column + 1) };
      gridCells(book, range).then(
        (block) => {
          if (asked.get(name) !== version) return;
          blocks.set(name, { version, block });
          drawSoon();
        },
        () => asked.delete(name),
      );
    }
    if (left > 0 && blocks.size > KEPT) {
      const now = new Set(names);
      for (const name of blocks.keys()) {
        if (blocks.size <= KEPT / 2) break;
        if (now.has(name)) continue;
        blocks.delete(name);
        asked.delete(name);
      }
    }
  }, [book, sheet, version, wanted, blocks, asked]);
  return blocks;
}

/** One cell of a row of a block. They are in order. */
export function cellIn(block: CellBlock | undefined, row: number, column: number): ShownCell | undefined {
  return block?.rows[(row - 1) % BLOCK_ROWS]?.find((c) => c[0] === column);
}

const ruler = document.createElement("canvas").getContext("2d")!;
const measured = new Map<string, number>();

/** Width of a text in a cell, in pixels. */
export function textWidth(text: string, mono: boolean, size: number, bold: boolean): number {
  // Every character has the same width in JetBrains Mono.
  if (mono) return text.length * size * 0.6;
  const name = `${bold ? 700 : 400} ${size}px Poppins`;
  const id = `${name} ${text}`;
  let width = measured.get(id);
  if (width === undefined) {
    if (measured.size > 20_000) measured.clear();
    ruler.font = `${name}, system-ui, sans-serif`;
    width = ruler.measureText(text).width;
    measured.set(id, width);
  }
  return width;
}
