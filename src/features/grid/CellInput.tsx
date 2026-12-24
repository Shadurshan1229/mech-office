import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { FUNCTIONS, openFunction, pinned, suggestions, LAST_COLUMN, LAST_ROW } from "../../lib/gridMath";
import { IS_MAC } from "../../shell/platform";
import { useGrid, useGridState, type Draft } from "./gridStore";

const ARROWS: Record<string, [number, number, "up" | "down" | "left" | "right"]> = {
  ArrowUp: [-1, 0, "up"],
  ArrowDown: [1, 0, "down"],
  ArrowLeft: [0, -1, "left"],
  ArrowRight: [0, 1, "right"],
};

/** Functions while a name is typed, and what a function needs while its brackets are open. */
function Hints({ draft, chosen, onPick }: { draft: Draft; chosen: number; onPick: (name: string) => void }) {
  const list = suggestions(draft.text, draft.caret);
  if (list) {
    return (
      <div role="listbox" aria-label="Functions" className="flex min-w-64 flex-col border border-border-strong bg-bg-base py-1">
        {list.names.map((name, i) => (
          <span
            key={name}
            role="option"
            aria-selected={i === chosen}
            onPointerDown={(e) => {
              e.preventDefault();
              onPick(name);
            }}
            className={`flex h-7 items-center gap-3 px-3 whitespace-nowrap ${i === chosen ? "bg-bg-hover" : "hover:bg-bg-hover"}`}
          >
            <span className="t-mono-sm text-text-primary">{name}</span>
            <span className="t-mono-sm text-text-muted">{FUNCTIONS[name]}</span>
          </span>
        ))}
      </div>
    );
  }
  const open = openFunction(draft.text, draft.caret);
  if (!open) return null;
  return (
    <span className="t-mono-sm block border border-border-strong bg-bg-base px-2.5 py-1.5 whitespace-nowrap text-text-secondary">
      <span className="text-text-primary">{open}</span>({FUNCTIONS[open]})
    </span>
  );
}

/**
 * Where text is typed: in the cell or in the bar above. The one in the cell is always there and has the
 * focus, so it also takes the keys that move the selection.
 */
export function CellInput({ field, className, style, inputRef, page }: { field: Draft["field"]; className: string; style?: React.CSSProperties; inputRef?: Ref<HTMLTextAreaElement>; page?: () => number }) {
  const grid = useGrid();
  const draft = useGridState((s) => s.draft);
  const sheet = useGridState((s) => s.info?.sheet);
  const input = useRef<HTMLTextAreaElement>(null);
  const [chosen, setChosen] = useState(0);
  const values = useRef(false);
  const mine = draft?.field === field;
  const list = mine ? suggestions(draft.text, draft.caret) : null;
  const names = list?.names.join() ?? "";
  useEffect(() => setChosen(0), [names]);

  // After changes that did not come from the keyboard.
  const set = mine ? draft.set : 0;
  useLayoutEffect(() => {
    if (!set || !input.current) return;
    input.current.focus({ preventScroll: true });
    const { caret } = grid.getState().draft!;
    input.current.setSelectionRange(caret, caret);
  }, [set, grid]);

  const accept = (name: string) => {
    if (!draft || !list) return;
    const head = `${draft.text.slice(0, list.from)}${name}(`;
    grid.replace(head + draft.text.slice(draft.caret), head.length);
  };

  const editing = (e: KeyboardEvent, d: Draft, mod: boolean): boolean => {
    const arrow = ARROWS[e.key];
    if (list && !e.altKey && !mod) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        setChosen((chosen + (e.key === "ArrowDown" ? 1 : list.names.length - 1)) % list.names.length);
        return true;
      }
      if (e.key === "Tab") {
        accept(list.names[chosen] ?? list.names[0]!);
        return true;
      }
    }
    if (e.key === "Enter" && e.altKey) {
      const { selectionStart: a, selectionEnd: b } = input.current!;
      grid.replace(`${d.text.slice(0, a)}\n${d.text.slice(b)}`, a + 1);
    } else if (e.key === "Enter") grid.enter(e.shiftKey ? -1 : 1);
    else if (e.key === "Tab") grid.enter(0, e.shiftKey ? -1 : 1);
    else if (e.key === "Escape") grid.cancel();
    else if (e.key === "F2") grid.setState({ draft: { ...d, typed: !d.typed } });
    else if (e.key === "F4") {
      const next = pinned(d.text, d.caret);
      if (next) grid.replace(next.text, next.caret);
    } else if (arrow && !mod && !e.altKey) {
      const from = d.point?.focus ?? grid.getState().anchor;
      const cell = { row: Math.min(Math.max(from.row + arrow[0], 1), LAST_ROW), column: Math.min(Math.max(from.column + arrow[1], 1), LAST_COLUMN) };
      if ((d.typed || d.point) && grid.point(cell, e.shiftKey)) return true;
      if (!d.typed || e.shiftKey) return false;
      grid.enter(arrow[0], arrow[1]);
    } else return false;
    return true;
  };

  const moving = (e: KeyboardEvent, mod: boolean): boolean => {
    const { info, anchor, focus } = grid.getState();
    if (!info) return false;
    const arrow = ARROWS[e.key];
    const at = e.shiftKey ? focus : anchor;
    const go = (row: number, column: number) => (e.shiftKey ? grid.select(anchor, { row, column }) : grid.select({ row, column }));
    const code = e.key.toLowerCase();
    if (arrow) {
      if (mod) void grid.edge(arrow[2], e.shiftKey);
      else grid.step(arrow[0], arrow[1], e.shiftKey);
    } else if (e.key === "Enter") grid.enter(e.shiftKey ? -1 : 1);
    else if (e.key === "Tab") grid.enter(0, e.shiftKey ? -1 : 1);
    else if (e.key === "F2") grid.start(null, "cell", false);
    else if (e.key === "Delete") void grid.run({ kind: "clear", range: grid.range() });
    else if (e.key === "Backspace") grid.start("", "cell", true);
    else if (e.key === "Home") go(mod ? 1 : at.row, 1);
    else if (e.key === "End") go(mod ? Math.max(info.rows, 1) : at.row, Math.max(info.columns, 1));
    else if ((e.key === "PageDown" || e.key === "PageUp") && mod) {
      const step = e.key === "PageDown" ? 1 : -1;
      let to = info.sheet + step;
      while (info.sheets[to]?.hidden) to += step;
      if (info.sheets[to]) void grid.showSheet(to);
    } else if (e.key === "PageDown" || e.key === "PageUp") {
      go(Math.min(Math.max(at.row + (e.key === "PageDown" ? 1 : -1) * (page?.() ?? 20), 1), LAST_ROW), at.column);
    } else if (e.key === " " && mod) grid.select({ row: 1, column: at.column }, { row: LAST_ROW, column: at.column }, false);
    else if (e.key === " " && e.shiftKey) grid.select({ row: at.row, column: 1 }, { row: at.row, column: LAST_COLUMN }, false);
    else if (!mod || e.altKey) return false;
    else if (code === "a") {
      const all = { row: Math.max(info.rows, 1), column: Math.max(info.columns, 1) };
      const { row, column, height, width } = grid.selection();
      const whole = row === 1 && column === 1 && height === all.row && width === all.column;
      grid.select({ row: 1, column: 1 }, whole ? { row: LAST_ROW, column: LAST_COLUMN } : all, false);
    } else if (code === "c") grid.copy(false);
    else if (code === "x") grid.copy(true);
    else if (code === "d" || code === "r") {
      const right = code === "r";
      const range = grid.range();
      // One row alone takes what is above it, and one column what is on its left.
      if (right && range.width === 1) {
        range.column--;
        range.width++;
      } else if (!right && range.height === 1) {
        range.row--;
        range.height++;
      }
      if (!e.shiftKey && range.row > 0 && range.column > 0) void grid.run({ kind: "repeat", range, right });
    } else if (code === "z") void grid.run({ kind: e.shiftKey ? "redo" : "undo" }, true);
    else if (code === "y" && !IS_MAC) void grid.run({ kind: "redo" }, true);
    else if (code === "b" || code === "i" || code === "u") {
      const [what, name] = ({ b: ["font.b", "bold"], i: ["font.i", "italic"], u: ["font.u", "underline"] } as const)[code];
      void grid.look(what, String(!grid.getState().picked?.look[name]));
    } else return false;
    return true;
  };

  const away = mine && draft.at.sheet !== sheet;
  const idle = !mine;
  return (
    <>
      <textarea
        ref={(el) => {
          input.current = el;
          if (typeof inputRef === "function") inputRef(el);
          else if (inputRef) inputRef.current = el;
        }}
        aria-label={field === "cell" ? "Cell" : "Formula"}
        data-typing
        data-idle={(field === "cell" && (idle || away)) || undefined}
        data-formula={(mine && draft.text.startsWith("=")) || undefined}
        className={className}
        style={style}
        rows={1}
        spellCheck={false}
        autoComplete="off"
        value={mine ? draft.text : ""}
        onChange={(e) => {
          const { value, selectionStart } = e.target;
          if (mine) grid.type(value, selectionStart);
          else grid.start(value, field, true);
        }}
        onSelect={(e) => {
          const { selectionStart, selectionEnd, value } = e.currentTarget;
          const now = grid.getState().draft;
          if (now?.field === field && selectionStart === selectionEnd && value === now.text && selectionStart !== now.caret) {
            grid.setState({ draft: { ...now, caret: selectionStart, point: null } });
          }
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          const mod = IS_MAC ? e.metaKey : e.ctrlKey;
          values.current = mod && e.shiftKey;
          if (draft ? editing(e, draft, mod) : moving(e, mod)) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onCopy={(e) => {
          if (draft) return;
          e.preventDefault();
          grid.copy(false);
        }}
        onCut={(e) => {
          if (draft) return;
          e.preventDefault();
          grid.copy(true);
        }}
        onPaste={(e) => {
          if (draft) return;
          e.preventDefault();
          const text = e.clipboardData.getData("text/plain");
          if (text) void grid.paste(text, values.current);
        }}
      />
      {mine && draft.text.startsWith("=") && !away && (
        <div data-typing className="pointer-events-auto absolute z-30" style={{ left: style?.left ?? 0, top: `calc(${typeof style?.top === "number" ? `${style.top + Number(style.minHeight ?? 28)}px` : "100%"} + 4px)` }}>
          <Hints draft={draft} chosen={chosen} onPick={accept} />
        </div>
      )}
    </>
  );
}
