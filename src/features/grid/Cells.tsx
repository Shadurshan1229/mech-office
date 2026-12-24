import { memo, type CSSProperties, type ReactNode } from "react";
import { NUMBER, OTHER, type CellBlock, type Line, type Look, type ShownCell } from "../../lib/grid";
import { brightness, holds, meets, mergeBlock, type Axis, type Block } from "../../lib/gridMath";
import { BLOCK_COLUMNS, BLOCK_ROWS, cellIn, textWidth } from "./blocks";

/** 11 points are normal in Excel, and 12 pixels are normal here. */
const pixels = (points: number | undefined): number => Math.round(((points ?? 11) * 12) / 11);
const PAD = 7;

const ends = { left: "flex-start", center: "center", right: "flex-end" };
const uprights = { top: "flex-start", center: "center" };

const css = (line: Line | null): string | undefined => (line ? `${line[0]}px ${line[1]} ${line[2] || "currentColor"}` : undefined);

type Box = { x: number; y: number; w: number; h: number };

function ShownText({ box, text, kind, look, room = [0, 0] }: { box: Box; text: string; kind: number; look: Look; room?: [left: number, right: number] }) {
  const { x, y, w, h } = box;
  const size = pixels(look.size);
  const align = look.align ?? (kind === NUMBER ? "right" : kind === OTHER ? "center" : "left");
  const number = kind === NUMBER;
  let shown = text;
  let before = 0;
  let after = 0;
  if (text && !look.wrap) {
    const extra = textWidth(text, number, size, !!look.bold) + PAD * 2 - w;
    if (extra > 0) {
      // A number that is cut off would be a wrong number.
      if (number) shown = "#".repeat(Math.max(1, Math.floor((w - PAD * 2) / (size * 0.6))));
      else if (align === "left") after = Math.min(extra, room[1]);
      else if (align === "right") before = Math.min(extra, room[0]);
    }
  }
  // Colours from the file. Text on a fill without a colour of its own is black or white, whichever can be read.
  const ink = look.color ?? (look.fill ? (brightness(look.fill) > 0.55 ? "#000000" : "#FFFFFF") : undefined);
  const style = {
    left: x - before,
    top: y,
    width: w - 1 + before + after,
    height: h - 1,
    justifyContent: ends[align],
    textAlign: align,
    alignItems: look.upright ? uprights[look.upright] : "flex-end",
    fontSize: size === 12 ? undefined : size,
    lineHeight: size === 12 ? undefined : `${Math.round(size * 1.4)}px`,
    fontWeight: look.bold ? 700 : undefined,
    fontStyle: look.italic ? "italic" : undefined,
    textDecoration: look.underline || look.strike ? `${look.underline ? "underline " : ""}${look.strike ? "line-through" : ""}` : undefined,
    "--ink": ink,
  } as CSSProperties;
  return (
    <>
      {look.fill && <span className="absolute" style={{ left: x - 1, top: y - 1, width: w + 1, height: h + 1, background: look.fill }} />}
      {text && (
        <span className="grid-cell" data-number={number || undefined} data-wrap={look.wrap || undefined} data-dim={(!look.fill && look.color && brightness(look.color) < 0.5) || undefined} style={style}>
          <span>{shown}</span>
        </span>
      )}
      {look.borders && (
        <span
          className="pointer-events-none absolute text-text-primary"
          style={{
            left: x - 1,
            top: y - 1,
            width: w + 1,
            height: h + 1,
            borderTop: css(look.borders[0]),
            borderRight: css(look.borders[1]),
            borderBottom: css(look.borders[2]),
            borderLeft: css(look.borders[3]),
          }}
        />
      )}
    </>
  );
}

const PLAIN: Look = {};
const lookOf = (block: CellBlock, cell: ShownCell): Look => block.looks[cell[2]] ?? PLAIN;

/** Cells of one block. The blocks beside it say how far long texts may run on. */
export const BlockCells = memo(function BlockCells({
  at,
  block,
  before,
  after,
  rows,
  columns,
  merges,
}: {
  /** First row and column. */
  at: [number, number];
  block: CellBlock;
  before: CellBlock | undefined;
  after: CellBlock | undefined;
  rows: Axis;
  columns: Axis;
  merges: [number, number, number, number][];
}) {
  const [firstRow, firstColumn] = at;
  const here = { row: firstRow, column: firstColumn, height: BLOCK_ROWS, width: BLOCK_COLUMNS };
  const covered = merges.map(mergeBlock).filter((m) => meets(m, here));
  const drawn: ReactNode[] = [];

  /** Empty space beside a cell, up to `most` pixels of it. */
  const room = (row: number, cells: ShownCell[], column: number, step: 1 | -1, most: number): number => {
    let space = 0;
    for (let c = column + step; space < most && c >= Math.max(1, firstColumn - BLOCK_COLUMNS) && c < firstColumn + 2 * BLOCK_COLUMNS; c += step) {
      const inside = c >= firstColumn && c < firstColumn + BLOCK_COLUMNS;
      const beside = c < firstColumn ? before : after;
      if (!inside && !beside) break;
      const next = inside ? cells.find((n) => n[0] === c) : cellIn(beside, row, c);
      if (next?.[1] || covered.some((m) => holds(m, { row, column: c }))) break;
      space += columns.size(c);
    }
    return space;
  };

  block.rows.forEach((cells, i) => {
    const row = firstRow + i;
    const h = rows.size(row);
    if (h === 0 || cells.length === 0) return;
    const y = rows.start(row);
    for (const cell of cells) {
      const [column, text, , kind] = cell;
      const w = columns.size(column);
      if (w === 0 || covered.some((m) => holds(m, { row, column }))) continue;
      const look = lookOf(block, cell);
      const long = kind === 0 && !look.wrap && text.length * 4 > w - PAD * 2;
      const beside: [number, number] = long ? [look.align === "right" ? room(row, cells, column, -1, 1200) : 0, room(row, cells, column, 1, 1200)] : [0, 0];
      drawn.push(<ShownText key={`${row}:${column}`} box={{ x: columns.start(column), y, w, h }} text={text} kind={kind} look={look} room={beside} />);
    }
  });
  return drawn;
});

/** Merged cells show what is in the first one, over the lines between them. */
export function MergedCell({ merge, block, rows, columns }: { merge: Block; block: CellBlock | undefined; rows: Axis; columns: Axis }) {
  const x = columns.start(merge.column);
  const y = rows.start(merge.row);
  const box = { x, y, w: columns.start(merge.column + merge.width) - x, h: rows.start(merge.row + merge.height) - y };
  if (box.w <= 0 || box.h <= 0) return null;
  const cell = cellIn(block, merge.row, merge.column);
  return (
    <>
      <span className="absolute bg-bg-base" style={{ left: x, top: y, width: box.w - 1, height: box.h - 1 }} />
      {block && cell && <ShownText box={box} text={cell[1]} kind={cell[3]} look={lookOf(block, cell)} />}
    </>
  );
}
