import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { FileSpreadsheet, FileX } from "lucide-react";
import { toEngineError } from "../../lib/engine";
import { blocks, columnAt, columnEdges, columnName, MAX_ROWS, ROW_H } from "../../lib/sheetGrid";
import { IS_MAC } from "../../shell/platform";
import { openTable, tableCells, tableSize, type CellText, type SheetSize } from "./api";
import { Message } from "./Message";

const BLOCK_ROWS = 100;
const BLOCK_COLUMNS = 40;
/** Cells are dropped again after this many blocks, so a huge sheet cannot fill the memory. */
const KEEP_BLOCKS = 300;

/** Asks for cells in blocks and keeps the latest ones. */
function useCells(sheet: number, rows: number[], columns: number[]) {
  const store = useRef(new Map<string, CellText[][] | null>());
  const [, redraw] = useState(0);
  const wanted = `${rows[0]}-${rows.at(-1)} ${columns[0]}-${columns.at(-1)}`;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      for (const r of rows) {
        for (const c of columns) {
          const key = `${r}:${c}`;
          if (store.current.has(key)) continue;
          store.current.set(key, null);
          tableCells(sheet, r * BLOCK_ROWS, BLOCK_ROWS, c * BLOCK_COLUMNS, BLOCK_COLUMNS)
            .then((cells) => {
              store.current.set(key, cells);
              if (store.current.size > KEEP_BLOCKS) store.current.delete(store.current.keys().next().value!);
              redraw((n) => n + 1);
            })
            .catch(() => store.current.delete(key));
        }
      }
    }, 10);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `wanted` stands for both lists
  }, [sheet, wanted]);

  return (row: number, column: number): CellText | undefined =>
    store.current.get(`${Math.floor(row / BLOCK_ROWS)}:${Math.floor(column / BLOCK_COLUMNS)}`)?.[row % BLOCK_ROWS]?.[column % BLOCK_COLUMNS];
}

const HEAD = "t-mono-sm absolute flex items-center justify-center overflow-hidden";

/** One sheet. Only the cells in view exist. Lines are gaps over the border colour. Keyed by sheet. */
function Grid({ sheet, size }: { sheet: number; size: SheetSize }) {
  const rowCount = Math.min(size.rows, MAX_ROWS);
  const edges = useMemo(() => columnEdges(size.widths), [size.widths]);
  const numbersW = Math.max(String(rowCount).length * 8 + 20, 44);
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, left: 0, width: 0, height: 0 });
  const [picked, setPicked] = useState({ row: 0, column: 0 });

  useLayoutEffect(() => {
    const el = scroller.current!;
    const measure = () => setView({ top: el.scrollTop, left: el.scrollLeft, width: el.clientWidth, height: el.clientHeight });
    measure();
    el.focus({ preventScroll: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const firstRow = Math.max(Math.floor(view.top / ROW_H) - 4, 0);
  const lastRow = Math.min(Math.ceil((view.top + view.height) / ROW_H) + 4, rowCount - 1);
  const firstColumn = columnAt(edges, view.left);
  const lastColumn = columnAt(edges, view.left + view.width);
  const cell = useCells(sheet, blocks(firstRow, lastRow, BLOCK_ROWS), blocks(firstColumn, lastColumn, BLOCK_COLUMNS));

  const pick = (row: number, column: number) => {
    const to = { row: Math.min(Math.max(row, 0), rowCount - 1), column: Math.min(Math.max(column, 0), size.columns - 1) };
    setPicked(to);
    const el = scroller.current!;
    const top = to.row * ROW_H;
    const [left, right] = [edges[to.column]!, edges[to.column + 1]!];
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H - el.clientHeight;
    if (left < el.scrollLeft) el.scrollLeft = left;
    else if (right > el.scrollLeft + el.clientWidth) el.scrollLeft = Math.min(left, right - el.clientWidth);
  };

  const onKey = (e: KeyboardEvent) => {
    const command = IS_MAC ? e.metaKey : e.ctrlKey;
    const { row, column } = picked;
    const page = Math.max(Math.floor(view.height / ROW_H) - 1, 1);
    const key = e.key;
    if (command && key.toLowerCase() === "c") {
      if (!window.getSelection()?.toString()) void navigator.clipboard.writeText(cell(row, column)?.[0] ?? "").catch(() => {});
      return;
    }
    if (key === "ArrowDown") pick(command ? rowCount - 1 : row + 1, column);
    else if (key === "ArrowUp") pick(command ? 0 : row - 1, column);
    else if (key === "ArrowRight") pick(row, command ? size.columns - 1 : column + 1);
    else if (key === "ArrowLeft") pick(row, command ? 0 : column - 1);
    else if (key === "PageDown") pick(row + page, column);
    else if (key === "PageUp") pick(row - page, column);
    else if (key === "Home") pick(command ? 0 : row, 0);
    else if (key === "End") pick(command ? rowCount - 1 : row, size.columns - 1);
    else return;
    e.preventDefault();
  };

  const rows = Array.from({ length: lastRow - firstRow + 1 }, (_, i) => firstRow + i);
  const columns = Array.from({ length: lastColumn - firstColumn + 1 }, (_, i) => firstColumn + i);
  const shown = cell(picked.row, picked.column)?.[0] ?? "";

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-px bg-border-default">
      <div className="flex h-9 shrink-0 gap-px">
        <span className="t-mono-sm flex min-w-20 items-center justify-center bg-bg-base px-3 text-text-secondary">
          {columnName(picked.column)}
          {picked.row + 1}
        </span>
        <p aria-live="polite" className="t-mono-sm m-0 min-w-0 flex-1 overflow-y-auto bg-bg-base px-3 py-2 break-words whitespace-pre-wrap text-text-primary select-text">
          {shown}
        </p>
      </div>
      <div className="flex h-6.5 shrink-0 gap-px">
        <span className="shrink-0 bg-bg-base" style={{ width: numbersW }} />
        <div className="relative min-w-0 flex-1 overflow-hidden bg-bg-base">
          {columns.map((c) => (
            <span
              key={c}
              className={`${HEAD} inset-y-0 ${c === picked.column ? "bg-bg-hover text-text-primary" : "text-text-secondary"}`}
              style={{ left: edges[c]! - view.left, width: edges[c + 1]! - edges[c]! }}
            >
              {columnName(c)}
            </span>
          ))}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 gap-px">
        <div className="relative shrink-0 overflow-hidden bg-bg-base" style={{ width: numbersW }}>
          {rows.map((r) => (
            <span
              key={r}
              className={`${HEAD} inset-x-0 ${r === picked.row ? "bg-bg-hover text-text-primary" : "text-text-secondary"}`}
              style={{ top: r * ROW_H - view.top, height: ROW_H }}
            >
              {r + 1}
            </span>
          ))}
        </div>
        <div
          ref={scroller}
          tabIndex={0}
          role="grid"
          aria-label="Cells"
          aria-rowcount={size.rows}
          aria-colcount={size.columns}
          onKeyDown={onKey}
          onScroll={(e) => {
            const { scrollTop: top, scrollLeft: left } = e.currentTarget;
            setView((v) => ({ ...v, top, left }));
          }}
          className="min-w-0 flex-1 overflow-auto bg-bg-raised focus-visible:outline-none"
        >
          <div className="relative bg-border-default" style={{ width: edges.at(-1), height: rowCount * ROW_H }}>
            {rows.map((r) => (
              <div key={r} role="row" aria-rowindex={r + 1} className="absolute inset-x-0" style={{ top: r * ROW_H, height: ROW_H }}>
                {columns.map((c) => {
                  const [text, flags] = cell(r, c) ?? ["", 0];
                  const here = r === picked.row && c === picked.column;
                  return (
                    <span
                      key={c}
                      role="gridcell"
                      aria-colindex={c + 1}
                      aria-selected={here}
                      onMouseDown={() => pick(r, c)}
                      className={`t-mono-sm absolute top-0 truncate px-2.5 py-1 text-text-primary ${flags & 1 ? "text-right" : ""} ${flags & 2 ? "font-bold" : ""} ${
                        here ? "bg-bg-signal-subtle outline outline-border-signal" : "bg-bg-base"
                      }`}
                      style={{ left: edges[c], width: edges[c + 1]! - edges[c]! - 1, height: ROW_H - 1 }}
                    >
                      {text}
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

const count = (n: number, one: string, more: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : more}`;

/** Excel, OpenDocument and CSV files. Read only. */
export function SheetPreview({ onFacts }: { onFacts: (facts: string) => void }) {
  const [sheets, setSheets] = useState<string[]>([]);
  const [active, setActive] = useState(0);
  const [size, setSize] = useState<{ sheet: number; size: SheetSize } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    openTable().then(
      (info) => current && setSheets(info.sheets),
      (e) => current && setError(toEngineError(e).message),
    );
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    if (sheets.length === 0) return;
    let current = true;
    setError(null);
    tableSize(active).then(
      (found) => {
        if (!current) return;
        setSize({ sheet: active, size: found });
        const left = found.rows > MAX_ROWS ? `   ·   FIRST ${MAX_ROWS.toLocaleString("en-US")} SHOWN` : "";
        onFacts(`${count(found.rows, "ROW", "ROWS")}   ·   ${count(found.columns, "COLUMN", "COLUMNS")}${left}`);
      },
      (e) => current && setError(toEngineError(e).message),
    );
    return () => {
      current = false;
    };
  }, [sheets, active, onFacts]);

  const ready = size?.sheet === active ? size.size : null;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-px bg-border-default">
      {error ? (
        <Message icon={FileX} title="This sheet cannot be shown" text={error} error />
      ) : !ready ? (
        <p role="status" className="t-mono-caps m-0 flex flex-1 items-center justify-center bg-bg-raised text-text-secondary">
          OPENING
        </p>
      ) : ready.rows === 0 ? (
        <Message icon={FileSpreadsheet} title="This sheet is empty" />
      ) : (
        <Grid key={active} sheet={active} size={ready} />
      )}
      {sheets.length > 1 && (
        <div role="tablist" aria-label="Sheets" className="flex shrink-0 gap-1 overflow-x-auto bg-bg-base p-1.5">
          {sheets.map((name, i) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={i === active}
              onClick={() => setActive(i)}
              className={`t-label-md shrink-0 border px-2.5 py-1 whitespace-nowrap ${
                i === active ? "border-border-default bg-bg-raised text-text-primary" : "border-transparent text-text-secondary hover:bg-bg-hover"
              }`}
            >
              {name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
