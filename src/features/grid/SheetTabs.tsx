import { useEffect, useRef, useState } from "react";
import { Copy, Eye, EyeOff, Pencil, Plus, Trash2 } from "lucide-react";
import { Icon } from "../../components/Icon";
import type { MenuEntry } from "../office/Menu";
import { CursorMenu } from "./CursorMenu";
import { useGrid, useGridState } from "./gridStore";

function RenameField({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const field = useRef<HTMLInputElement>(null);
  const over = useRef(false);
  const done = (text: string | null) => {
    if (over.current) return;
    over.current = true;
    onDone(text);
  };
  useEffect(() => field.current?.select(), []);
  return (
    <input
      ref={field}
      autoFocus
      aria-label="Name of the sheet"
      defaultValue={name}
      maxLength={31}
      onBlur={(e) => done(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") done(e.currentTarget.value);
        else if (e.key === "Escape") done(null);
        e.stopPropagation();
      }}
      className="t-mono-sm h-6 w-36 border border-border-signal bg-bg-base px-2.5 text-text-primary focus-visible:outline-none"
    />
  );
}

/** The sheets of the workbook, under the cells (Figma 77:1009). */
export function SheetTabs() {
  const grid = useGrid();
  const { sheets, sheet } = useGridState((s) => s.info)!;
  const [renaming, setRenaming] = useState<number | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; index: number } | null>(null);
  const shown = sheets.map((s, index) => ({ ...s, index })).filter((s) => !s.hidden);
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Newer browsers give back a promise, which must not be the result of an effect.
    current.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [sheet, sheets.length]);

  const entries = (index: number): MenuEntry[] => {
    const at = shown.findIndex((s) => s.index === index);
    const only = shown.length === 1;
    return [
      { label: "Rename", icon: Pencil, run: () => setRenaming(index) },
      { label: "Duplicate", icon: Copy, run: () => void grid.run({ kind: "duplicateSheet", sheet: index }) },
      { label: "Move left", disabled: at === 0, run: () => void grid.run({ kind: "moveSheet", sheet: index, to: shown[at - 1]!.index }) },
      { label: "Move right", disabled: at === shown.length - 1, run: () => void grid.run({ kind: "moveSheet", sheet: index, to: shown[at + 1]!.index }) },
      "line",
      { label: "Hide", icon: EyeOff, disabled: only, run: () => void grid.run({ kind: "hideSheet", sheet: index, hidden: true }) },
      ...sheets.flatMap((s, i): MenuEntry[] => (s.hidden ? [{ label: `Show ${s.name}`, icon: Eye, run: () => void grid.run({ kind: "hideSheet", sheet: i, hidden: false }) }] : [])),
      "line",
      { label: "Delete", icon: Trash2, disabled: only, run: () => void grid.run({ kind: "deleteSheet", sheet: index }) },
    ];
  };

  return (
    <div role="tablist" aria-label="Sheets" data-typing className="flex shrink-0 items-center gap-1 overflow-x-auto bg-bg-base px-2 py-1.5">
      <button
        type="button"
        aria-label="Add a sheet"
        title="Add a sheet"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          grid.enter();
          void grid.run({ kind: "addSheet" });
        }}
        className="flex size-6 shrink-0 items-center justify-center text-icon-default hover:bg-bg-hover"
      >
        <Icon icon={Plus} />
      </button>
      {shown.map(({ name, index, color }) =>
        renaming === index ? (
          <RenameField
            key={index}
            name={name}
            onDone={(text) => {
              setRenaming(null);
              if (text?.trim() && text !== name) void grid.run({ kind: "renameSheet", sheet: index, name: text.trim() });
              grid.focusCells();
            }}
          />
        ) : (
          <button
            key={index}
            ref={index === sheet ? current : undefined}
            type="button"
            role="tab"
            aria-selected={index === sheet}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const { draft } = grid.getState();
              // A formula can take cells from another sheet.
              if (draft && !draft.text.startsWith("=")) grid.enter();
              void grid.showSheet(index);
            }}
            onDoubleClick={() => setRenaming(index)}
            onContextMenu={(e) => {
              e.preventDefault();
              grid.enter();
              setMenu({ x: e.clientX, y: e.clientY, index });
            }}
            className={`t-mono-sm flex h-6 shrink-0 items-center gap-2 border px-3 whitespace-nowrap ${
              index === sheet ? "border-border-strong bg-bg-hover text-text-primary" : "border-transparent text-text-secondary hover:bg-bg-hover"
            }`}
          >
            {color && <span aria-hidden className="size-2" style={{ background: color }} />}
            {name}
          </button>
        ),
      )}
      {menu && <CursorMenu x={menu.x} y={menu.y} entries={entries(menu.index)} onClose={() => setMenu(null)} />}
    </div>
  );
}
