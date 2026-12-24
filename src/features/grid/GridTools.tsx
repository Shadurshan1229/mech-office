import {
  AlignCenter, AlignLeft, AlignRight, ArrowDownAZ, Baseline, Bold, Columns3, Grid2x2, Italic, PaintBucket, Redo2, Search, Snowflake, Strikethrough, TableCellsMerge, Underline, Undo2,
  WrapText,
} from "lucide-react";
import { Select } from "../../components/Select";
import { CURRENCIES, FORMATS, joinFormat, splitFormat } from "../../lib/gridMath";
import { ColorMenu } from "../office/ColorMenu";
import { Menu } from "../office/Menu";
import { ToolButton, ToolRow, ToolSep } from "../office/OfficeBar";
import { useGrid, useGridState } from "./gridStore";
import { borders, hideEntries, lineEntries, sortEntries } from "./menus";

const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36];

/** What can be done with the selected cells (Figma 77:1009). */
export function GridTools({ onFind }: { onFind: () => void }) {
  const grid = useGrid();
  const info = useGridState((s) => s.info)!;
  const picked = useGridState((s) => s.picked);
  useGridState((s) => s.focus);
  const anchor = useGridState((s) => s.anchor);
  const look = picked?.look ?? {};
  const { currency, base } = splitFormat(picked?.format ?? "general");
  const size = look.size ?? 11;
  const { sheet, frozenRows, frozenColumns, merges } = info;
  const range = grid.range();
  const merged = merges.some(([row, column]) => row === anchor.row && column === anchor.column);

  const set = (what: string, value: string) => {
    void grid.look(what, value);
    grid.focusCells();
  };
  const toggle = (what: string, on: boolean | undefined) => () => set(what, String(!on));
  const align = (to: "left" | "center" | "right") => () => set("alignment.horizontal", look.align === to ? "general" : to);
  const freeze = (rows: number, columns: number) => () => void grid.run({ kind: "freeze", sheet, rows, columns });
  const withCurrent = <T extends string | number>(list: { value: T; label: string }[], value: T) =>
    list.some((o) => o.value === value) ? list : [{ value, label: String(value) }, ...list];

  return (
    <ToolRow>
      <ToolButton label="Undo" icon={Undo2} disabled={!info.canUndo} onClick={() => void grid.run({ kind: "undo" }, true)} />
      <ToolButton label="Redo" icon={Redo2} disabled={!info.canRedo} onClick={() => void grid.run({ kind: "redo" }, true)} />
      <ToolSep />
      <Select label="Currency" className="w-28" value={currency} options={CURRENCIES.map((c) => ({ value: c.code, label: c.label }))} onChange={(code) => set("num_fmt", joinFormat(code, base))} />
      <Select label="Number format" className="ml-1 w-32" value={base} options={withCurrent(FORMATS, base)} onChange={(next) => set("num_fmt", joinFormat(currency, next))} />
      <ToolSep />
      <Select label="Text size" className="w-14" value={size} options={withCurrent(SIZES.map((n) => ({ value: n, label: String(n) })), size)} onChange={(n) => set("font.size", String(n))} />
      <span className="w-1" />
      <ToolButton label="Bold" icon={Bold} pressed={!!look.bold} onClick={toggle("font.b", look.bold)} />
      <ToolButton label="Italic" icon={Italic} pressed={!!look.italic} onClick={toggle("font.i", look.italic)} />
      <ToolButton label="Underline" icon={Underline} pressed={!!look.underline} onClick={toggle("font.u", look.underline)} />
      <ToolButton label="Strike through" icon={Strikethrough} pressed={!!look.strike} onClick={toggle("font.strike", look.strike)} />
      <ColorMenu label="Text colour" icon={Baseline} value={look.color ?? null} none="Standard colour" onPick={(c) => set("font.color", c ?? "")} />
      <ColorMenu label="Fill" icon={PaintBucket} value={look.fill ?? null} none="No fill" onPick={(c) => set("fill.color", c ?? "")} />
      <Menu
        label="Borders"
        icon={Grid2x2}
        entries={[
          { label: "All borders", run: () => borders(grid, "all") },
          { label: "Outside", run: () => borders(grid, "outer") },
          { label: "Top", run: () => borders(grid, "top") },
          { label: "Bottom", run: () => borders(grid, "bottom") },
          { label: "No borders", run: () => borders(grid, "none") },
        ]}
      />
      <ToolSep />
      <ToolButton label="Align left" icon={AlignLeft} pressed={look.align === "left"} onClick={align("left")} />
      <ToolButton label="Center" icon={AlignCenter} pressed={look.align === "center"} onClick={align("center")} />
      <ToolButton label="Align right" icon={AlignRight} pressed={look.align === "right"} onClick={align("right")} />
      <ToolButton label="Wrap text" icon={WrapText} pressed={!!look.wrap} onClick={toggle("alignment.wrap_text", look.wrap)} />
      <ToolButton
        label={merged ? "Split merged cells" : "Merge cells"}
        icon={TableCellsMerge}
        pressed={merged}
        disabled={!merged && range.height * range.width === 1}
        onClick={() => void grid.run({ kind: merged ? "unmerge" : "merge", range })}
      />
      <ToolSep />
      <Menu label="Sort" icon={ArrowDownAZ} entries={sortEntries(grid)} />
      <Menu label="Rows and columns" icon={Columns3} entries={[...lineEntries(grid, { rows: true, columns: true }), "line", ...hideEntries(grid, true), ...hideEntries(grid, false)]} />
      <Menu
        label="Freeze"
        icon={Snowflake}
        entries={[
          { label: "Freeze the top row", checked: frozenRows === 1 && frozenColumns === 0, run: freeze(1, 0) },
          { label: "Freeze the first column", checked: frozenRows === 0 && frozenColumns === 1, run: freeze(0, 1) },
          { label: "Freeze above and left of this cell", disabled: anchor.row + anchor.column === 2, run: freeze(anchor.row - 1, anchor.column - 1) },
          { label: "Freeze nothing", disabled: frozenRows + frozenColumns === 0, run: freeze(0, 0) },
        ]}
      />
      <ToolButton label="Find" icon={Search} onClick={onFind} />
    </ToolRow>
  );
}
