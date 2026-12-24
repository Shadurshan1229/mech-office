import { memo, type ReactNode } from "react";
import { LAST_COLUMN, LAST_ROW, meets, mergeBlock, references, type Axis, type Block } from "../../lib/gridMath";
import { columnName } from "../../lib/sheetGrid";
import { BLOCK_COLUMNS, BLOCK_ROWS, blockOf, key, type Blocks, type Span } from "./blocks";
import { BlockCells, MergedCell } from "./Cells";
import { useGrid, useGridState } from "./gridStore";

export const HEAD_H = 28;
/** One pixel of the screen. Lines of 1 px would be one or two of them, depending on where they are. */
const hair = (): number => Math.max(1, Math.floor(window.devicePixelRatio)) / window.devicePixelRatio;
const STANDARD: [number, number, number, number][] = [];

/** Rows or columns of some blocks, without the hidden ones. */
function* visible([from, to]: Span, size: number, last: number, axis: Axis): Generator<number> {
  for (let i = from * size + 1; i <= Math.min((to + 1) * size, last); i++) if (axis.size(i) > 0) yield i;
}

export function Rect({ block, children, className }: { block: Block; children?: ReactNode; className: string }) {
  const rows = useGridState((s) => s.rowAxis);
  const columns = useGridState((s) => s.columnAxis);
  // One pixel further out: over the lines around the cells.
  const x = Math.max(columns.start(block.column) - 1, 0);
  const y = Math.max(rows.start(block.row) - 1, 0);
  const w = columns.start(block.column + block.width) - x;
  const h = rows.start(block.row + block.height) - y;
  if (w <= 0 || h <= 0) return null;
  return (
    <span className={`pointer-events-none absolute ${className}`} style={{ left: x, top: y, width: w, height: h }}>
      {children}
    </span>
  );
}

/** The selection, the cells that a formula speaks of, and where the fill handle is going. */
export function Marks({ filling }: { filling: Block | null }) {
  const grid = useGrid();
  useGridState((s) => s.focus);
  const anchor = useGridState((s) => s.anchor);
  const draft = useGridState((s) => s.draft);
  const content = useGridState((s) => s.picked?.content);
  const info = useGridState((s) => s.info)!;
  const selected = grid.selection();
  const merge = info.merges.map(mergeBlock).find((m) => m.row === anchor.row && m.column === anchor.column);
  const active = merge ?? { ...anchor, height: 1, width: 1 };
  const one = selected.height === active.height && selected.width === active.width;
  const home = draft ? info.sheets[draft.at.sheet]?.name : info.sheets[info.sheet]!.name;
  const here = info.sheets[info.sheet]!.name;
  const used = references(draft?.text ?? (one ? (content ?? "") : "")).filter((r) => (r.sheet ?? home)?.toLowerCase() === here.toLowerCase());
  return (
    <>
      {used.map((r, i) => (
        <Rect key={i} block={r.block} className="border border-dashed border-border-signal bg-bg-signal-subtle" />
      ))}
      {!draft && (
        <>
          {!one && <Rect block={selected} className="border border-border-signal bg-bg-signal-subtle" />}
          <Rect block={active} className="border-2 border-border-signal" />
          <Rect block={selected} className="">
            <span className="absolute -right-0.75 -bottom-0.75 size-2 border border-bg-base bg-bg-signal" />
          </Rect>
          {filling && <Rect block={filling} className="border-2 border-dashed border-border-signal" />}
        </>
      )}
    </>
  );
}

export type Frame = { left: number; top: number; width: number; height: number; x: number; y: number };

/** A part of the sheet: all of it, or the rows and columns that stay when it scrolls. `x` and `y` are where it begins. */
export const Pane = memo(function Pane({
  frame,
  rowBlocks,
  columnBlocks,
  blocks,
  filling,
}: {
  frame: Frame;
  rowBlocks: Span;
  columnBlocks: Span;
  blocks: Blocks;
  /** Changes when there are new cells in `blocks`. */
  drawn: string;
  filling: Block | null;
}) {
  const rows = useGridState((s) => s.rowAxis);
  const columns = useGridState((s) => s.columnAxis);
  const merges = useGridState((s) => s.info?.merges ?? STANDARD);
  const lines = useGridState((s) => s.info?.lines ?? true);
  const x = columns.start(columnBlocks[0] * BLOCK_COLUMNS + 1);
  const y = rows.start(rowBlocks[0] * BLOCK_ROWS + 1);
  const width = columns.start(Math.min((columnBlocks[1] + 1) * BLOCK_COLUMNS, LAST_COLUMN) + 1) - x;
  const height = rows.start(Math.min((rowBlocks[1] + 1) * BLOCK_ROWS, LAST_ROW) + 1) - y;
  const shown: Block = {
    row: rowBlocks[0] * BLOCK_ROWS + 1,
    column: columnBlocks[0] * BLOCK_COLUMNS + 1,
    height: (rowBlocks[1] - rowBlocks[0] + 1) * BLOCK_ROWS,
    width: (columnBlocks[1] - columnBlocks[0] + 1) * BLOCK_COLUMNS,
  };
  const cells: ReactNode[] = [];
  for (let r = rowBlocks[0]; r <= rowBlocks[1]; r++) {
    for (let c = columnBlocks[0]; c <= columnBlocks[1]; c++) {
      const kept = blocks.get(key(r, c));
      if (!kept) continue;
      cells.push(
        <BlockCells
          key={key(r, c)}
          at={[r * BLOCK_ROWS + 1, c * BLOCK_COLUMNS + 1]}
          block={kept.block}
          before={blocks.get(key(r, c - 1))?.block}
          after={blocks.get(key(r, c + 1))?.block}
          rows={rows}
          columns={columns}
          merges={merges}
        />,
      );
    }
  }
  return (
    <div className="absolute overflow-hidden bg-bg-base" style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height }}>
      <div className="absolute" style={{ left: -frame.x, top: -frame.y }}>
        {lines && (
          <>
            {[...visible(columnBlocks, BLOCK_COLUMNS, LAST_COLUMN, columns)].map((c) => (
              <span key={`c${c}`} className="absolute bg-border-default" style={{ left: columns.start(c + 1) - 1, top: y, width: hair(), height }} />
            ))}
            {[...visible(rowBlocks, BLOCK_ROWS, LAST_ROW, rows)].map((r) => (
              <span key={`r${r}`} className="absolute bg-border-default" style={{ top: rows.start(r + 1) - 1, left: x, width, height: hair() }} />
            ))}
          </>
        )}
        {cells}
        {merges
          .map(mergeBlock)
          .filter((m) => meets(m, shown))
          .map((m) => (
            <MergedCell key={key(m.row, m.column)} merge={m} block={blocks.get(key(blockOf(m.row, BLOCK_ROWS), blockOf(m.column, BLOCK_COLUMNS)))?.block} rows={rows} columns={columns} />
          ))}
        <Marks filling={filling} />
      </div>
    </div>
  );
});

/** A, B, C over the cells. */
export function ColumnHeads({ frame, span }: { frame: Frame; span: Span }) {
  const grid = useGrid();
  const columns = useGridState((s) => s.columnAxis);
  useGridState((s) => s.anchor);
  useGridState((s) => s.focus);
  const { column, width, height } = grid.selection();
  return (
    <div className="absolute overflow-hidden bg-bg-panel" style={{ left: frame.left, top: 0, width: frame.width, height: HEAD_H }}>
      {[...visible(span, BLOCK_COLUMNS, LAST_COLUMN, columns)].map((c) => {
        const on = c >= column && c < column + width;
        return (
          <span
            key={c}
            className={`t-mono-sm absolute flex h-full items-center justify-center overflow-hidden ${
              on ? (height === LAST_ROW ? "bg-bg-inverse text-text-inverse" : "bg-bg-panel-strong text-text-primary") : "text-text-secondary"
            }`}
            style={{ left: columns.start(c) - frame.x, width: columns.size(c) }}
          >
            {columnName(c - 1)}
            <span aria-hidden className="absolute top-0 h-full bg-border-default" style={{ left: "calc(100% - 1px)", width: hair() }} />
          </span>
        );
      })}
      <span aria-hidden className="absolute left-0 w-full bg-border-default" style={{ top: "calc(100% - 1px)", height: hair() }} />
    </div>
  );
}

/** 1, 2, 3 beside the cells. */
export function RowHeads({ frame, span, width: head }: { frame: Frame; span: Span; width: number }) {
  const grid = useGrid();
  const rows = useGridState((s) => s.rowAxis);
  useGridState((s) => s.anchor);
  useGridState((s) => s.focus);
  const { row, height, width } = grid.selection();
  return (
    <div className="absolute overflow-hidden bg-bg-base" style={{ left: 0, top: frame.top, width: head, height: frame.height }}>
      {[...visible(span, BLOCK_ROWS, LAST_ROW, rows)].map((r) => {
        const on = r >= row && r < row + height;
        return (
          <span
            key={r}
            className={`t-mono-sm absolute flex w-full items-center justify-center overflow-hidden ${
              on ? (width === LAST_COLUMN ? "bg-bg-inverse text-text-inverse" : "bg-bg-panel-strong text-text-primary") : "text-text-secondary"
            }`}
            style={{ top: rows.start(r) - frame.y, height: rows.size(r) }}
          >
            {r}
            <span aria-hidden className="absolute left-0 w-full bg-border-default" style={{ top: "calc(100% - 1px)", height: hair() }} />
          </span>
        );
      })}
      <span aria-hidden className="absolute top-0 h-full bg-border-default" style={{ left: "calc(100% - 1px)", width: hair() }} />
    </div>
  );
}
