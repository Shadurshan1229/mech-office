import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { holds, LAST_COLUMN, LAST_ROW, meets, mergeBlock, type Block, type Cell } from "../../lib/gridMath";
import { CellInput } from "./CellInput";
import { BLOCK_COLUMNS, BLOCK_ROWS, blockOf, key, useBlocks, type Span } from "./blocks";
import { CursorMenu } from "./CursorMenu";
import { useGrid, useGridState } from "./gridStore";
import { cellEntries } from "./menus";
import { ColumnHeads, HEAD_H, Pane, RowHeads, type Frame } from "./Panes";

type View = { rows: Span; columns: Span; width: number; height: number };
type Hit = Cell & { part: "cell" | "row" | "column" | "corner" | "handle" | "rowEdge" | "columnEdge" };
const CURSORS: Record<Hit["part"], string> = {
  cell: "cell", row: "default", column: "default", corner: "default", handle: "crosshair", rowEdge: "row-resize", columnEdge: "col-resize",
};
/** Pixels around an edge or the handle that count as it. */
const NEAR = 4;
const SMALLEST = 4;

/** Where the fill goes: from the selection straight to one side. */
function fillTo(from: Block, to: Cell): Block | null {
  if (holds(from, to)) return null;
  const down = to.row - (from.row + from.height - 1);
  const up = from.row - to.row;
  const right = to.column - (from.column + from.width - 1);
  const left = from.column - to.column;
  const most = Math.max(down, up, right, left);
  if (most === down) return { ...from, height: from.height + down };
  if (most === up) return { ...from, row: to.row, height: from.height + up };
  if (most === right) return { ...from, width: from.width + right };
  return { ...from, column: to.column, width: from.width + left };
}

/** The cells. The browser scrolls them, and only those in view exist. */
export function Sheet({ active }: { active: boolean }) {
  const grid = useGrid();
  const info = useGridState((s) => s.info)!;
  const rows = useGridState((s) => s.rowAxis);
  const columns = useGridState((s) => s.columnAxis);
  const anchor = useGridState((s) => s.anchor);
  const focus = useGridState((s) => s.focus);
  const draft = useGridState((s) => s.draft);
  const reveal = useGridState((s) => s.reveal);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ rows: [0, 0], columns: [0, 0], width: 0, height: 0 });
  /** Rows and columns that somebody scrolled to, past the last ones in use. */
  const [reached, setReached] = useState({ rows: 0, columns: 0 });
  const [filling, setFilling] = useState<Block | null>(null);
  const [sizing, setSizing] = useState<{ left: number; top: number; width: number; height: number; text: string; x: number; y: number } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; part: Hit["part"] } | null>(null);

  const { sheet, frozenRows, frozenColumns } = info;
  const beyond = (index: number, last: number) => (index === last ? 0 : index);
  const lastRow = Math.min(Math.max(info.rows + 100, 200, reached.rows, beyond(Math.max(anchor.row, focus.row), LAST_ROW) + 50), LAST_ROW);
  const lastColumn = Math.min(Math.max(info.columns + 10, 30, reached.columns, beyond(Math.max(anchor.column, focus.column), LAST_COLUMN) + 10), LAST_COLUMN);
  const width = columns.start(lastColumn + 1);
  const height = rows.start(lastRow + 1);
  const frozenW = columns.start(frozenColumns + 1);
  const frozenH = rows.start(frozenRows + 1);
  const digits = String(Math.min((view.rows[1] + 1) * BLOCK_ROWS, lastRow)).length;
  const headW = Math.max(44, digits * 7 + 16);

  const look = useCallback(() => {
    const el = scroller.current;
    if (!el || el.clientHeight === 0) return;
    const { scrollTop, scrollLeft, clientWidth, clientHeight } = el;
    const span = (from: number, to: number, axis: typeof rows, size: number, last: number): Span => [blockOf(axis.at(from), size), blockOf(Math.min(axis.at(to), last), size)];
    // A bit more than what is in view, so that slow scrolling never shows a gap.
    const next: View = {
      rows: span(scrollTop + frozenH - 200, scrollTop + clientHeight + 200, rows, BLOCK_ROWS, LAST_ROW),
      columns: span(scrollLeft + frozenW - 200, scrollLeft + clientWidth + 200, columns, BLOCK_COLUMNS, LAST_COLUMN),
      width: clientWidth,
      height: clientHeight,
    };
    setView((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
    if (scrollTop + clientHeight > el.scrollHeight - 200) setReached((r) => ({ ...r, rows: Math.min(rows.at(scrollTop + clientHeight) + 100, LAST_ROW) }));
    if (scrollLeft + clientWidth > el.scrollWidth - 100) setReached((r) => ({ ...r, columns: Math.min(columns.at(scrollLeft + clientWidth) + 10, LAST_COLUMN) }));
  }, [rows, columns, frozenH, frozenW]);

  const placeLayer = useCallback(() => {
    const el = scroller.current;
    if (el && layer.current) layer.current.style.transform = `translate(${-el.scrollLeft}px, ${-el.scrollTop}px)`;
  }, []);

  useLayoutEffect(() => {
    look();
    const watcher = new ResizeObserver(look);
    watcher.observe(scroller.current!);
    return () => watcher.disconnect();
  }, [look]);

  // Each sheet starts where it was left, as far as its selection says.
  useLayoutEffect(() => {
    scroller.current!.scrollTo(0, 0);
    setReached({ rows: 0, columns: 0 });
  }, [sheet]);

  // The cell that the keyboard is at comes into view.
  const target = draft?.point?.focus ?? (draft ? draft.at : focus);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || (draft && draft.at.sheet !== sheet && !draft.point)) return;
    const { row, column } = target;
    // Whole rows and columns are in view already, wherever they end.
    const whole = draft ? { height: 1, width: 1 } : grid.selection();
    if (row > frozenRows && whole.height < LAST_ROW) {
      const top = rows.start(row) - frozenH;
      const bottom = rows.start(row + 1) - (el.clientHeight - headH);
      if (el.scrollTop > top) el.scrollTop = top;
      else if (el.scrollTop < bottom) el.scrollTop = Math.min(bottom, top);
    }
    if (column > frozenColumns && whole.width < LAST_COLUMN) {
      const left = columns.start(column) - frozenW;
      const right = columns.start(column + 1) - (el.clientWidth - headW);
      if (el.scrollLeft > left) el.scrollLeft = left;
      else if (el.scrollLeft < right) el.scrollLeft = Math.min(right, left);
    }
    placeLayer();
    // Only when something asks for it. Otherwise a change far away would scroll back here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal, draft?.set, sheet]);

  useEffect(() => {
    grid.focusCells = () => input.current?.focus({ preventScroll: true });
  }, [grid]);
  useEffect(() => {
    if (!active) return;
    grid.focusCells();
    // A key that goes nowhere goes to the cells.
    const onKey = () => {
      if (document.activeElement === document.body && !document.querySelector("dialog[open]")) grid.focusCells();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active, grid]);

  const hit = (clientX: number, clientY: number): Hit | null => {
    const el = scroller.current!;
    const box = el.getBoundingClientRect();
    const px = clientX - box.left;
    const py = clientY - box.top;
    if (px >= el.clientWidth || py >= el.clientHeight) return null;
    const x = px - headW < frozenW ? px - headW : px - headW + el.scrollLeft;
    const y = py - headH < frozenH ? py - headH : py - headH + el.scrollTop;
    const cell = { row: rows.at(y), column: columns.at(x) };
    if (px < headW && py < headH) return { ...cell, part: "corner" };
    if (py < headH) {
      const start = columns.start(cell.column);
      if (start + columns.size(cell.column) - x <= NEAR) return { ...cell, part: "columnEdge" };
      if (x - start < NEAR && cell.column > 1) return { ...cell, column: cell.column - 1, part: "columnEdge" };
      return { ...cell, part: "column" };
    }
    if (px < headW) {
      const start = rows.start(cell.row);
      if (start + rows.size(cell.row) - y <= NEAR) return { ...cell, part: "rowEdge" };
      if (y - start < NEAR && cell.row > 1) return { ...cell, row: cell.row - 1, part: "rowEdge" };
      return { ...cell, part: "row" };
    }
    const chosen = grid.selection();
    const right = columns.start(chosen.column + chosen.width);
    const bottom = rows.start(chosen.row + chosen.height);
    if (!grid.getState().draft && Math.abs(x - right) <= NEAR + 1 && Math.abs(y - bottom) <= NEAR + 1) return { ...cell, part: "handle" };
    return { ...cell, part: "cell" };
  };

  /** Follows the pointer until it is let go, and scrolls when it leaves the cells. */
  const drag = (move: (at: Cell, x: number, y: number) => void, done: () => void, scrolls: { x: boolean; y: boolean }) => {
    const el = scroller.current!;
    const box = el.getBoundingClientRect();
    let last: { x: number; y: number } | null = null;
    let frame = 0;
    const follow = () => {
      if (!last) return;
      const right = box.left + el.clientWidth;
      const bottom = box.top + el.clientHeight;
      const out = (at: number, from: number, to: number) => (at < from ? at - from : at > to ? at - to : 0);
      const dx = scrolls.x ? out(last.x, box.left + headW, right) : 0;
      const dy = scrolls.y ? out(last.y, box.top + headH, bottom) : 0;
      if (dx || dy) {
        el.scrollBy(dx / 3, dy / 3);
        frame = requestAnimationFrame(follow);
      } else frame = 0;
      const x = Math.min(Math.max(last.x, box.left + headW), right - 1);
      const y = Math.min(Math.max(last.y, box.top + headH), bottom - 1);
      const px = x - box.left - headW;
      const py = y - box.top - headH;
      move({ row: rows.at(py < frozenH && !dy ? py : py + el.scrollTop), column: columns.at(px < frozenW && !dx ? px : px + el.scrollLeft) }, last.x, last.y);
    };
    const onMove = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY };
      if (!frame) follow();
    };
    const onEnd = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      done();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  };

  const resize = (at: Hit, startX: number, startY: number) => {
    const column = at.part === "columnEdge";
    const axis = column ? columns : rows;
    const index = column ? at.column : at.row;
    const before = axis.size(index);
    let size = before;
    const el = scroller.current!;
    const box = el.getBoundingClientRect();
    const show = (x: number, y: number) => {
      const end = axis.start(index) + size + (column ? headW : headH) - (index <= (column ? frozenColumns : frozenRows) ? 0 : column ? el.scrollLeft : el.scrollTop);
      const text = `${Math.round(size)} px`;
      setSizing(
        column
          ? { left: end - 1, top: 0, width: 2, height: el.clientHeight, text, x: x - box.left + 12, y: HEAD_H + 4 }
          : { left: 0, top: end - 1, width: el.clientWidth, height: 2, text, x: headW + 4, y: y - box.top + 12 },
      );
    };
    show(startX, startY);
    drag(
      (_, x, y) => {
        size = Math.max(SMALLEST, before + (column ? x - startX : y - startY));
        show(x, y);
      },
      () => {
        setSizing(null);
        if (size === before) return;
        // All of the selected ones get the same size.
        const s = grid.selection();
        const many = column ? s.height === LAST_ROW && index >= s.column && index < s.column + s.width : s.width === LAST_COLUMN && index >= s.row && index < s.row + s.height;
        const from = many ? (column ? s.column : s.row) : index;
        const to = many ? from + (column ? s.width : s.height) - 1 : index;
        void grid.run({ kind: column ? "widths" : "heights", sheet, from, to, size: Math.round(size) });
      },
      { x: false, y: false },
    );
  };

  const onPointerDown = (e: ReactPointerEvent) => {
    const at = hit(e.clientX, e.clientY);
    if (!at) return;
    // The text that is being typed keeps the focus.
    e.preventDefault();
    const cell = { row: at.row, column: at.column };
    if (e.button === 0 && at.part === "cell" && grid.point(cell, e.shiftKey)) {
      return drag((to) => void grid.point(to, true), () => {}, { x: true, y: true });
    }
    grid.enter();
    grid.focusCells();
    if (e.button === 2) {
      const chosen = grid.selection();
      const whole = at.part === "column" || at.part === "columnEdge" ? { ...cell, row: 1, height: LAST_ROW, width: 1 } : at.part === "row" || at.part === "rowEdge" ? { ...cell, column: 1, height: 1, width: LAST_COLUMN } : { ...cell, height: 1, width: 1 };
      const inside = meets(chosen, whole) && chosen.height >= whole.height && chosen.width >= whole.width;
      if (!inside && at.part !== "corner") grid.select({ row: whole.row, column: whole.column }, { row: whole.row + whole.height - 1, column: whole.column + whole.width - 1 }, false);
      return;
    }
    if (e.button !== 0) return;
    const from = e.shiftKey ? grid.getState().anchor : cell;
    if (at.part === "corner") grid.select({ row: 1, column: 1 }, { row: LAST_ROW, column: LAST_COLUMN }, false);
    else if (at.part === "columnEdge" || at.part === "rowEdge") resize(at, e.clientX, e.clientY);
    else if (at.part === "column") {
      const pick = (to: Cell) => grid.select({ row: 1, column: from.column }, { row: LAST_ROW, column: to.column }, false);
      pick(cell);
      drag(pick, () => {}, { x: true, y: false });
    } else if (at.part === "row") {
      const pick = (to: Cell) => grid.select({ row: from.row, column: 1 }, { row: to.row, column: LAST_COLUMN }, false);
      pick(cell);
      drag(pick, () => {}, { x: false, y: true });
    } else if (at.part === "handle") {
      const source = grid.selection();
      let to: Block | null = null;
      drag(
        (now) => {
          to = fillTo(source, now);
          setFilling(to);
        },
        () => {
          setFilling(null);
          if (to) void grid.run({ kind: "fill", from: { sheet, ...source }, to: { sheet, ...to } }, true);
        },
        { x: true, y: true },
      );
    } else {
      grid.select(from, e.shiftKey ? cell : from, false);
      let last = cell;
      drag(
        (to) => {
          if (to.row === last.row && to.column === last.column) return;
          last = to;
          grid.select(grid.getState().anchor, to, false);
        },
        () => {},
        { x: true, y: true },
      );
    }
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const at = hit(e.clientX, e.clientY);
    if (!at) return;
    if (at.part === "columnEdge") {
      const s = grid.selection();
      const many = s.height === LAST_ROW && at.column >= s.column && at.column < s.column + s.width;
      void grid.run({ kind: "fitColumns", sheet, from: many ? s.column : at.column, to: many ? s.column + s.width - 1 : at.column });
    } else if (at.part === "cell" && !grid.getState().draft) grid.start(null, "cell", false);
  };

  const headH = HEAD_H;
  const frozenSpan = (last: number, size: number): Span => [0, blockOf(Math.max(last, 1), size)];
  const topRows = frozenSpan(frozenRows, BLOCK_ROWS);
  const leftColumns = frozenSpan(frozenColumns, BLOCK_COLUMNS);
  const merges = info.merges;
  const wanted = useMemo(() => {
    const names = new Set<string>();
    const add = (r: Span, c: Span) => {
      for (let i = r[0]; i <= r[1]; i++) for (let j = c[0]; j <= c[1]; j++) names.add(key(i, j));
    };
    const parts: [Span, Span][] = [[view.rows, view.columns]];
    if (frozenRows) parts.push([[0, topRows[1]], view.columns]);
    if (frozenColumns) parts.push([view.rows, [0, leftColumns[1]]]);
    if (frozenRows && frozenColumns) parts.push([[0, topRows[1]], [0, leftColumns[1]]]);
    for (const [r, c] of parts) add(r, c);
    // What merged cells show can be far above them.
    for (const m of merges.map(mergeBlock)) {
      const at: [number, number] = [blockOf(m.row, BLOCK_ROWS), blockOf(m.column, BLOCK_COLUMNS)];
      const end: [number, number] = [blockOf(m.row + m.height - 1, BLOCK_ROWS), blockOf(m.column + m.width - 1, BLOCK_COLUMNS)];
      if (parts.some(([r, c]) => at[0] <= r[1] && end[0] >= r[0] && at[1] <= c[1] && end[1] >= c[0])) names.add(key(...at));
    }
    return [...names].join(" ");
  }, [view, merges, frozenRows, frozenColumns, topRows[1], leftColumns[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const blocks = useBlocks(wanted);
  const drawn = wanted.split(" ").map((name) => blocks.get(name)?.version ?? 0).join();

  const main: Frame = { left: headW + frozenW, top: headH + frozenH, width: width - frozenW, height: height - frozenH, x: frozenW, y: frozenH };
  const top: Frame = { ...main, top: headH, height: frozenH, y: 0 };
  const left: Frame = { ...main, left: headW, width: frozenW, x: 0 };
  const corner: Frame = { left: headW, top: headH, width: frozenW, height: frozenH, x: 0, y: 0 };

  // The text field is over the cell that is edited. It grows with its text, up to the end of the sheet.
  const cell = draft?.at.sheet === sheet ? draft.at : anchor;
  const merge = merges.map(mergeBlock).find((m) => m.row === cell.row && m.column === cell.column);
  const place = merge ?? { ...cell, height: 1, width: 1 };
  const scrollFix = { x: cell.column <= frozenColumns, y: cell.row <= frozenRows };
  const cellW = columns.start(place.column + place.width) - columns.start(place.column) + 1;
  const cellH = rows.start(place.row + place.height) - rows.start(place.row) + 1;
  const text = draft?.field === "cell" ? draft.text : "";
  const longest = Math.max(...text.split("\n").map((l) => l.length));
  const inputW = Math.min(Math.max(cellW, longest * 7.6 + 24), Math.max(cellW, view.width - headW - 40));
  const lines = text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil((l.length * 7.6 + 16) / inputW)), 0);
  const inputStyle = {
    left: Math.max(columns.start(place.column) - 1, 0) + (scrollFix.x ? (scroller.current?.scrollLeft ?? 0) : 0),
    top: Math.max(rows.start(place.row) - 1, 0) + (scrollFix.y ? (scroller.current?.scrollTop ?? 0) : 0),
    width: draft?.field === "cell" ? inputW : undefined,
    minHeight: cellH,
    height: draft?.field === "cell" ? Math.max(cellH, lines * 16 + 12) : undefined,
  };

  return (
    <div className="relative min-h-0 min-w-0 flex-1">
      <div
        ref={scroller}
        role="grid"
        aria-label={info.sheets[sheet]?.name}
        aria-rowcount={info.rows}
        aria-colcount={info.columns}
        data-typing
        className="absolute inset-0 overflow-auto bg-bg-base"
        onScroll={() => {
          placeLayer();
          look();
        }}
        onPointerDown={onPointerDown}
        onPointerMove={(e) => {
          if (e.buttons) return;
          const at = hit(e.clientX, e.clientY);
          e.currentTarget.style.cursor = at ? CURSORS[at.part] : "";
        }}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => {
          e.preventDefault();
          const at = hit(e.clientX, e.clientY);
          if (at) setMenu({ x: e.clientX, y: e.clientY, part: at.part });
        }}
      >
        <div className="relative" style={{ width: headW + width, height: headH + height }}>
          {/* These take no room, so all of them begin at the top left corner. */}
          <div className="sticky top-0 left-0 z-20 size-0">
            <span className="absolute top-0 left-0 bg-bg-panel" style={{ width: headW, height: headH }}>
              <span aria-hidden className="absolute inset-y-0 right-0 w-px bg-border-default" />
              <span aria-hidden className="absolute inset-x-0 bottom-0 h-px bg-border-default" />
            </span>
            {frozenColumns > 0 && <ColumnHeads frame={corner} span={leftColumns} />}
            {frozenRows > 0 && <RowHeads frame={corner} span={topRows} width={headW} />}
            {frozenRows > 0 && frozenColumns > 0 && <Pane frame={corner} rowBlocks={topRows} columnBlocks={leftColumns} blocks={blocks} drawn={drawn} filling={filling} />}
            {frozenRows > 0 && <span className="absolute left-0 h-px bg-border-strong" style={{ top: headH + frozenH - 1, width: view.width }} />}
            {frozenColumns > 0 && <span className="absolute top-0 w-px bg-border-strong" style={{ left: headW + frozenW - 1, height: view.height }} />}
          </div>
          <div className="sticky top-0 z-10 size-0">
            <ColumnHeads frame={main} span={view.columns} />
            {frozenRows > 0 && <Pane frame={top} rowBlocks={topRows} columnBlocks={view.columns} blocks={blocks} drawn={drawn} filling={filling} />}
          </div>
          <div className="sticky left-0 z-10 size-0">
            <RowHeads frame={main} span={view.rows} width={headW} />
            {frozenColumns > 0 && <Pane frame={left} rowBlocks={view.rows} columnBlocks={leftColumns} blocks={blocks} drawn={drawn} filling={filling} />}
          </div>
          <Pane frame={main} rowBlocks={view.rows} columnBlocks={view.columns} blocks={blocks} drawn={drawn} filling={filling} />
        </div>
      </div>
      <div className="pointer-events-none absolute z-20 overflow-hidden" style={{ left: headW, top: headH, width: Math.max(view.width - headW, 0), height: Math.max(view.height - headH, 0) }}>
        <div ref={layer}>
          <CellInput field="cell" inputRef={input} className="grid-input pointer-events-auto" style={inputStyle} page={() => Math.max(1, Math.floor((view.height - headH - frozenH) / 28) - 1)} />
        </div>
      </div>
      {sizing && (
        <div className="pointer-events-none absolute z-20 overflow-hidden" style={{ left: 0, top: 0, width: view.width, height: view.height }}>
          <span className="absolute bg-bg-signal" style={{ left: sizing.left, top: sizing.top, width: sizing.width, height: sizing.height }} />
          <span className="t-mono-sm absolute bg-bg-inverse px-1.5 py-0.5 whitespace-nowrap text-text-inverse" style={{ left: sizing.x, top: sizing.y }}>
            {sizing.text}
          </span>
        </div>
      )}
      {menu && <CursorMenu x={menu.x} y={menu.y} entries={cellEntries(grid, menu.part)} onClose={() => { setMenu(null); grid.focusCells(); }} />}
    </div>
  );
}

