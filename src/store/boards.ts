import { create } from "zustand";
import { addFile, keysBetween, type Plan } from "../lib/pagePlan";
import { everyN, type Range } from "../lib/splitRanges";

export type BoardOptions = { keepBookmarksAndLinks: boolean; bookmarkPerFile: boolean; normalizeA4: boolean };

/** Merge & organize state of one open document. Other files can be added to it. */
export type Board = {
  plan: Plan;
  past: Plan[];
  future: Plan[];
  /** The plan as last saved, or as first opened. Anything else is unsaved work. */
  savedPlan: Plan;
  selected: ReadonlySet<string>;
  /** Where a shift-click range starts. */
  anchor: string | null;
  /** Null follows the suggested name. */
  outName: string | null;
  options: BoardOptions;
};

export type SplitMode = "ranges" | "every" | "each";
export type SplitPlan = {
  mode: SplitMode;
  ranges: Range[];
  every: number;
  active: number;
  template: string;
  newFolder: boolean;
  keepBookmarks: boolean;
};

type BoardsState = {
  boards: Record<string, Board>;
  splits: Record<string, SplitPlan>;
  ensure: (docId: string, pageCount: number) => void;
  /** Changes the plan as one undo step. Returning the same plan records nothing. */
  edit: (docId: string, change: (plan: Plan) => Plan) => void;
  undo: (docId: string) => void;
  redo: (docId: string) => void;
  select: (docId: string, key: string, how: "only" | "toggle" | "range") => void;
  selectAll: (docId: string) => void;
  clearSelection: (docId: string) => void;
  patchBoard: (docId: string, change: Partial<Pick<Board, "outName" | "options" | "savedPlan">>) => void;
  patchSplit: (docId: string, change: Partial<SplitPlan>) => void;
  drop: (docId: string) => void;
};

const HISTORY = 100;

/** Keeps only what still exists after the plan changed. */
function withPlan(board: Board, plan: Plan): Board {
  const keys = new Set(plan.flatMap((s) => s.pages.map((p) => p.key)));
  return {
    ...board,
    plan,
    selected: new Set([...board.selected].filter((k) => keys.has(k))),
    anchor: board.anchor !== null && keys.has(board.anchor) ? board.anchor : null,
  };
}

export const useBoards = create<BoardsState>((set) => {
  const change = (docId: string, fn: (board: Board) => Board) =>
    set((s) => {
      const board = s.boards[docId];
      if (!board) return s;
      const next = fn(board);
      return next === board ? s : { boards: { ...s.boards, [docId]: next } };
    });

  return {
    boards: {},
    splits: {},

    ensure: (docId, pageCount) =>
      set((s) => {
        if (s.boards[docId]) return s;
        const plan = addFile([], docId, pageCount);
        const board: Board = {
          plan,
          past: [],
          future: [],
          savedPlan: plan,
          selected: new Set(),
          anchor: null,
          outName: null,
          options: { keepBookmarksAndLinks: true, bookmarkPerFile: true, normalizeA4: false },
        };
        const split: SplitPlan = {
          mode: "ranges",
          ranges: everyN(pageCount, pageCount),
          every: Math.min(5, Math.max(1, pageCount - 1)),
          active: 0,
          template: "{name}-part-{n}.pdf",
          newFolder: true,
          keepBookmarks: true,
        };
        return { boards: { ...s.boards, [docId]: board }, splits: { ...s.splits, [docId]: split } };
      }),

    edit: (docId, fn) =>
      change(docId, (b) => {
        const plan = fn(b.plan);
        if (plan === b.plan) return b;
        return { ...withPlan(b, plan), past: [...b.past, b.plan].slice(-HISTORY), future: [] };
      }),

    undo: (docId) =>
      change(docId, (b) => {
        const plan = b.past.at(-1);
        return plan ? { ...withPlan(b, plan), past: b.past.slice(0, -1), future: [b.plan, ...b.future] } : b;
      }),

    redo: (docId) =>
      change(docId, (b) => {
        const plan = b.future[0];
        return plan ? { ...withPlan(b, plan), past: [...b.past, b.plan], future: b.future.slice(1) } : b;
      }),

    select: (docId, key, how) =>
      change(docId, (b) => {
        if (how === "range") {
          return { ...b, selected: new Set(keysBetween(b.plan, b.anchor ?? key, key)), anchor: b.anchor ?? key };
        }
        if (how === "only") return { ...b, selected: new Set([key]), anchor: key };
        const selected = new Set(b.selected);
        if (!selected.delete(key)) selected.add(key);
        return { ...b, selected, anchor: key };
      }),

    selectAll: (docId) =>
      change(docId, (b) => ({ ...b, selected: new Set(b.plan.flatMap((s) => s.pages.map((p) => p.key))) })),
    clearSelection: (docId) => change(docId, (b) => (b.selected.size ? { ...b, selected: new Set(), anchor: null } : b)),
    patchBoard: (docId, patch) => change(docId, (b) => ({ ...b, ...patch })),
    patchSplit: (docId, patch) =>
      set((s) => {
        const split = s.splits[docId];
        return split ? { splits: { ...s.splits, [docId]: { ...split, ...patch } } } : s;
      }),

    drop: (docId) =>
      set((s) => {
        const { [docId]: _board, ...boards } = s.boards;
        const { [docId]: _split, ...splits } = s.splits;
        return { boards, splits };
      }),
  };
});

/** Whether another document's board holds this file, now or one undo away. */
export const usedElsewhere = (docId: string): boolean =>
  Object.entries(useBoards.getState().boards).some(
    ([owner, b]) =>
      owner !== docId && [b.plan, ...b.past, ...b.future].some((plan) => plan.some((s) => s.docId === docId)),
  );

export const hasUnsavedWork = (docId: string): boolean => {
  const board = useBoards.getState().boards[docId];
  return board !== undefined && board.plan !== board.savedPlan;
};
