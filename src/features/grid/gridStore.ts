import { createContext, useContext } from "react";
import { createStore, useStore, type StoreApi } from "zustand";
import { toEngineError } from "../../lib/engine";
import {
  closeGrid, draftGrid, gridCopy, gridEdge, gridEdit, gridFind, gridPaste, gridPick, gridSheet, openGrid, saveGrid,
  type Edit, type Lost, type Picked, type Place, type Range, type SheetInfo, type Toward,
} from "../../lib/grid";
import {
  between, blockName, CELL_H, CELL_W, holds, LAST_COLUMN, LAST_ROW, makeAxis, mergeBlock, sheetPrefix, wantsReference, withMerges,
  type Axis, type Block, type Cell,
} from "../../lib/gridMath";
import type { SavedFile } from "../../lib/officeFile";
import { useOffice, type OfficeDoc } from "../../store/office";
import { useUi } from "../../store/ui";

/** Text that is being typed into a cell. */
export type Draft = {
  at: Place;
  text: string;
  /** What was there before. Entering the same again changes nothing. */
  before: string;
  /** Typed over a cell: arrow keys enter it and move on. Otherwise they move the caret. */
  typed: boolean;
  /** The field that has the focus. */
  field: "cell" | "bar";
  caret: number;
  /** Counts the changes that did not come from the keyboard, after which the caret must be set. */
  set: number;
  /** The reference that clicks and arrow keys are pointing out, as a part of the text. */
  point: { from: number; to: number; anchor: Cell; focus: Cell } | null;
};

export type GridState = {
  book: string;
  info: SheetInfo | null;
  lost: Lost[];
  error: string | null;
  /** A change takes so long that people should know about it. */
  busy: boolean;
  /** Goes up with every change. Cells of an older one are asked for again. */
  version: number;
  rowAxis: Axis;
  columnAxis: Axis;
  /** The corners of the selection. The first one is the cell that typing goes to. */
  anchor: Cell;
  focus: Cell;
  picked: Picked | null;
  draft: Draft | null;
  /** Counts the times that the selection must come into view. */
  reveal: number;
};

export type Grid = StoreApi<GridState> & {
  selection: () => Block;
  range: () => Range;
  active: () => Place;
  open: () => Promise<void>;
  close: () => void;
  save: (path: string, expected: string | null) => Promise<SavedFile>;
  keepDraft: (id: string) => Promise<void>;
  /** Waits for the changes that are under way, and for text that is still being typed. */
  settled: () => Promise<void>;
  /** Back to the cells, after a list or a window. The sheet sets it. */
  focusCells: () => void;
  run: (edit: Edit, select?: boolean) => Promise<void>;
  look: (what: string, value: string) => Promise<void>;
  showSheet: (sheet: number) => Promise<void>;
  select: (anchor: Cell, focus?: Cell, reveal?: boolean) => void;
  step: (down: number, right: number, extend: boolean) => void;
  edge: (toward: Toward, extend: boolean) => Promise<void>;
  start: (text: string | null, field: Draft["field"], typed: boolean) => void;
  type: (text: string, caret: number) => void;
  replace: (text: string, caret: number) => void;
  /** Enters the text, then moves by so many cells. */
  enter: (down?: number, right?: number) => void;
  cancel: () => void;
  /** Puts a cell into the formula. False if the formula has no place for it. */
  point: (cell: Cell, extend: boolean) => boolean;
  copy: (cut: boolean) => void;
  paste: (text: string, values?: boolean) => Promise<void>;
  pasteFromMenu: (values: boolean) => Promise<void>;
  find: (text: string, back: boolean) => Promise<boolean>;
};

const notice = (e: unknown) => useUi.getState().showNotice(toEngineError(e).message);
const FIRST: Cell = { row: 1, column: 1 };
const STANDARD = { rowAxis: makeAxis(CELL_H, [], LAST_ROW), columnAxis: makeAxis(CELL_W, [], LAST_COLUMN) };

/** The text that was copied here last, for when the system does not let us read its clipboard. */
let lastCopied: string | null = null;

/** The state of one open workbook. The cells themselves stay in Rust. */
export function createGrid(doc: OfficeDoc): Grid {
  const book = crypto.randomUUID();
  const store = createStore<GridState>(() => ({
    book,
    info: null,
    lost: [],
    error: null,
    busy: false,
    version: 0,
    ...STANDARD,
    anchor: FIRST,
    focus: FIRST,
    picked: null,
    draft: null,
    reveal: 0,
  }));
  const { getState: get, setState: set } = store;

  /** Changes run one after the other, in the order in which they were made. */
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => {});
    return next;
  };

  const places = new Map<number, { anchor: Cell; focus: Cell }>();

  const show = (info: SheetInfo) => {
    const { info: old } = get();
    const same = old?.sheet === info.sheet;
    if (old && !same) places.set(old.sheet, { anchor: get().anchor, focus: get().focus });
    // Cells are drawn again when this list is another one.
    if (same && JSON.stringify(old.merges) === JSON.stringify(info.merges)) info.merges = old.merges;
    set((s) => ({
      info,
      version: s.version + 1,
      // Many changes leave the sizes alone.
      rowAxis: same && JSON.stringify(old.heights) === JSON.stringify(info.heights) ? s.rowAxis : makeAxis(CELL_H, info.heights, LAST_ROW),
      columnAxis: same && JSON.stringify(old.widths) === JSON.stringify(info.widths) ? s.columnAxis : makeAxis(CELL_W, info.widths, LAST_COLUMN),
      ...(same ? {} : (places.get(info.sheet) ?? { anchor: FIRST, focus: FIRST })),
      ...(same ? {} : { reveal: s.reveal + 1 }),
    }));
  };

  const selection = (): Block => {
    const { anchor, focus, info } = get();
    return withMerges(between(anchor, focus), info?.merges ?? []);
  };
  const sheet = () => get().info?.sheet ?? 0;
  const range = (): Range => ({ sheet: sheet(), ...selection() });
  const active = (): Place => ({ sheet: sheet(), ...get().anchor });

  /** Merged cells are one cell, and that is their first. */
  const snap = (cell: Cell): Cell => {
    const merge = get().info?.merges.find((m) => holds(mergeBlock(m), cell));
    return merge ? { row: merge[0], column: merge[1] } : cell;
  };

  let picking = false;
  let pickAgain = false;
  /** Asks what the selection holds. While an answer is on its way, only the last question counts. */
  const pick = async (): Promise<void> => {
    if (picking) return void (pickAgain = true);
    picking = true;
    do {
      pickAgain = false;
      try {
        const picked = await gridPick(book, active(), range());
        if (!pickAgain) set({ picked });
      } catch {
        /* the workbook was closed */
      }
    } while (pickAgain);
    picking = false;
  };

  const select: Grid["select"] = (anchor, focus = anchor, reveal = true) => {
    set((s) => ({ anchor: focus === anchor ? snap(anchor) : anchor, focus, reveal: s.reveal + (reveal ? 1 : 0) }));
    void pick();
  };
  const selectBlock = (b: Block) => select({ row: b.row, column: b.column }, { row: b.row + b.height - 1, column: b.column + b.width - 1 });

  const change = async (work: () => Promise<SheetInfo>, follow: boolean): Promise<void> => {
    // At once, so that a save right after it knows about it.
    useOffice.getState().changed(doc.id);
    const slow = window.setTimeout(() => set({ busy: true }), 400);
    try {
      await inTurn(async () => {
        const info = await work();
        show(info);
        if (follow && info.select) selectBlock(info.select);
        else void pick();
      });
    } catch (e) {
      notice(e);
    } finally {
      window.clearTimeout(slow);
      if (get().busy) set({ busy: false });
    }
  };

  const run: Grid["run"] = (edit, follow = false) => change(() => gridEdit(book, edit), follow);

  /** The next cell in a direction that is not hidden. */
  const next = (from: Cell, down: number, right: number): Cell => {
    const { rowAxis, columnAxis } = get();
    let { row, column } = from;
    const row1 = row + down;
    const column1 = column + right;
    row = Math.min(Math.max(row1, 1), LAST_ROW);
    column = Math.min(Math.max(column1, 1), LAST_COLUMN);
    while (down && rowAxis.size(row) === 0 && row > 1 && row < LAST_ROW) row += Math.sign(down);
    while (right && columnAxis.size(column) === 0 && column > 1 && column < LAST_COLUMN) column += Math.sign(right);
    // Everything beyond is hidden.
    if (rowAxis.size(row) === 0) row = from.row;
    if (columnAxis.size(column) === 0) column = from.column;
    return { row, column };
  };

  const step: Grid["step"] = (down, right, extend) => {
    const { anchor, focus, info } = get();
    if (extend) {
      const at = next(focus, down, right);
      set((s) => ({ focus: at, reveal: s.reveal + 1 }));
      return void pick();
    }
    // Out of merged cells on the side where the arrow points.
    const merge = info?.merges.find((m) => holds(mergeBlock(m), anchor));
    const from = merge ? { row: anchor.row + (down > 0 ? merge[2] - 1 : 0), column: anchor.column + (right > 0 ? merge[3] - 1 : 0) } : anchor;
    select(next(from, down, right));
  };

  const edge: Grid["edge"] = async (toward, extend) => {
    const { anchor, focus } = get();
    try {
      // After the changes before it: they decide where the edge is.
      const to = await inTurn(() => gridEdge(book, { sheet: sheet(), ...(extend ? focus : anchor) }, toward));
      const cell = { row: to.row, column: to.column };
      if (extend) select(get().anchor, cell);
      else select(cell);
    } catch (e) {
      notice(e);
    }
  };

  /** Column where a row of entries with Tab began. Enter goes back to it. */
  let tabStart: number | null = null;

  const enter: Grid["enter"] = (down = 0, right = 0) => {
    const { draft } = get();
    if (draft) {
      set({ draft: null });
      const { at, text, before } = draft;
      if (text !== before) void run({ kind: "input", cell: at, text });
      if (at.sheet !== sheet()) void grid.showSheet(at.sheet);
    }
    if (!down && !right) return;
    if (right) {
      tabStart ??= get().anchor.column;
      return step(0, right, false);
    }
    const back = tabStart;
    tabStart = null;
    if (back !== null && down > 0) select(next({ row: get().anchor.row, column: back }, down, 0));
    else step(down, 0, false);
  };

  const grid: Grid = Object.assign(store, {
    selection,
    range,
    active,
    open: async () => {
      try {
        const { lost, info } = await inTurn(() => openGrid(book, doc.copy ?? doc.source, doc.draftVersion === null ? null : doc.id));
        // Our own copy has lost it already.
        set({ lost: doc.copy ? [] : lost });
        show(info);
        void pick();
      } catch (e) {
        set({ error: toEngineError(e).message });
      }
    },
    close: () => void inTurn(() => closeGrid(book)).catch(() => {}),
    save: (path: string, expected: string | null) => {
      enter();
      return inTurn(() => saveGrid(book, path, expected));
    },
    keepDraft: (id: string) => inTurn(() => draftGrid(book, id)),
    settled: () => {
      enter();
      return queue.then(() => {});
    },
    focusCells: () => {},
    run,
    look: (what: string, value: string) => run({ kind: "look", range: range(), what, value }),
    showSheet: async (index: number) => {
      if (index === sheet()) return;
      try {
        show(await inTurn(() => gridSheet(book, index)));
        void pick();
      } catch (e) {
        notice(e);
      }
    },
    select: (anchor: Cell, focus?: Cell, reveal?: boolean) => {
      tabStart = null;
      select(anchor, focus, reveal);
    },
    step,
    edge,
    start: (text: string | null, field: Draft["field"], typed: boolean) => {
      const { picked, info } = get();
      if (!info) return;
      const before = picked?.content ?? "";
      const now = text ?? before;
      set((s) => ({ draft: { at: active(), text: now, before, typed, field, caret: now.length, set: 1, point: null }, reveal: s.reveal + 1 }));
    },
    type: (text: string, caret: number) => set((s) => (s.draft ? { draft: { ...s.draft, text, caret, point: text === s.draft.text ? s.draft.point : null } } : {})),
    replace: (text: string, caret: number) => set((s) => (s.draft ? { draft: { ...s.draft, text, caret, set: s.draft.set + 1, point: null } } : {})),
    enter,
    cancel: () => {
      const { draft } = get();
      set({ draft: null });
      if (draft && draft.at.sheet !== sheet()) void grid.showSheet(draft.at.sheet);
    },
    point: (cell: Cell, extend: boolean) => {
      const { draft, info } = get();
      if (!draft || !info) return false;
      const { text, caret, point } = draft;
      if (!point && !wantsReference(text, caret)) return false;
      const from = point?.from ?? caret;
      const anchor = extend && point ? point.anchor : cell;
      const name = (info.sheet === draft.at.sheet ? "" : sheetPrefix(info.sheets[info.sheet]!.name)) + blockName(between(anchor, cell));
      const to = from + name.length;
      set({
        draft: { ...draft, text: text.slice(0, from) + name + text.slice(point?.to ?? caret), caret: to, set: draft.set + 1, point: { from, to, anchor, focus: cell } },
      });
      return true;
    },
    copy: (cut: boolean) => {
      const text = inTurn(() => gridCopy(book, range(), cut)).then((t) => (lastCopied = t));
      // WebKit wants the clipboard to be asked for at once, and lets the text come later.
      const item = new ClipboardItem({ "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })) });
      navigator.clipboard.write([item]).catch(async () => {
        try {
          await navigator.clipboard.writeText(await text);
        } catch (e) {
          notice(e);
        }
      });
    },
    paste: (text: string, values = false) => {
      const at = range();
      return change(() => gridPaste(book, at, text, values), true);
    },
    pasteFromMenu: async (values: boolean) => {
      const text = await navigator.clipboard.readText().catch(() => lastCopied);
      if (text) await grid.paste(text, values);
      else useUi.getState().showNotice("There is nothing to paste here yet.");
    },
    find: async (text: string, back: boolean) => {
      try {
        const hit = await gridFind(book, text, active(), back);
        if (hit) select({ row: hit.row, column: hit.column });
        return hit !== null;
      } catch (e) {
        notice(e);
        return false;
      }
    },
  });
  return grid;
}

export const GridContext = createContext<Grid | null>(null);
/** The workbook of the screen around it. */
export const useGrid = (): Grid => useContext(GridContext)!;
export const useGridState = <T>(pick: (s: GridState) => T): T => useStore(useGrid(), pick);
