import { useEffect, useState, type ReactNode } from "react";
import { blockName, cellName, parseBlock, references } from "../../lib/gridMath";
import { useUi } from "../../store/ui";
import { CellInput } from "./CellInput";
import { useGrid, useGridState } from "./gridStore";

/** A formula with the names of cells in orange (Figma 77:1009). */
function Colored({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const { from, to } of references(text)) {
    parts.push(text.slice(at, from), <span key={from} className="text-text-signal">{text.slice(from, to)}</span>);
    at = to;
  }
  parts.push(text.slice(at));
  return parts;
}

function NameBox() {
  const grid = useGrid();
  const anchor = useGridState((s) => s.anchor);
  useGridState((s) => s.focus);
  const name = blockName(grid.selection());
  const [text, setText] = useState<string | null>(null);
  useEffect(() => setText(null), [name]);
  const go = async () => {
    const { info } = grid.getState();
    const [, sheet, cells] = /^(?:(.+)!)?(.+)$/.exec((text ?? "").trim()) ?? [];
    setText(null);
    const block = parseBlock(cells ?? "");
    const index = sheet ? info!.sheets.findIndex((s) => s.name.toLowerCase() === sheet.replace(/^'|'$/g, "").toLowerCase()) : info!.sheet;
    grid.focusCells();
    if (!block || index < 0) return useUi.getState().showNotice("Type a cell like B7, a range like A1:C9, or a sheet with a cell like Data!B7.");
    await grid.showSheet(index);
    grid.select({ row: block.row, column: block.column }, { row: block.row + block.height - 1, column: block.column + block.width - 1 });
  };
  return (
    <input
      aria-label="Selected cells"
      title={`Selected: ${cellName(anchor)}. Type a cell to go there.`}
      value={text ?? name}
      spellCheck={false}
      onFocus={(e) => {
        setText(name);
        e.target.select();
      }}
      onBlur={() => setText(null)}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") void go();
        else if (e.key === "Escape") grid.focusCells();
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
      className="t-mono-sm w-24 shrink-0 bg-bg-base px-3 text-text-primary focus:outline-none focus-visible:bg-bg-hover"
    />
  );
}

/** Name of the cell and what is in it, over the cells. */
export function FormulaBar() {
  const grid = useGrid();
  const draft = useGridState((s) => s.draft);
  const content = useGridState((s) => s.picked?.content ?? "");
  const typing = draft?.field === "bar";
  const shown = draft?.text ?? content;
  const lines = Math.min(typing ? shown.split("\n").length : 1, 6);
  return (
    <div className="flex shrink-0 gap-px bg-border-default">
      <NameBox />
      <div className="relative flex min-w-0 flex-1 gap-3 bg-bg-base px-3">
        <span aria-hidden className="t-mono-sm flex h-8 items-center text-text-secondary">fx</span>
        <div className="relative min-w-0 flex-1" data-typing>
          {typing ? (
            <CellInput
              field="bar"
              className="t-mono-sm absolute inset-0 size-full resize-none bg-bg-base py-2 whitespace-pre-wrap text-text-primary outline-none select-text focus-visible:outline-none"
            />
          ) : (
            <span
              role="textbox"
              aria-label="Formula"
              onPointerDown={(e) => {
                e.preventDefault();
                if (draft) grid.setState({ draft: { ...draft, field: "bar", typed: false, set: draft.set + 1 } });
                else grid.start(null, "bar", false);
              }}
              className="t-mono-sm flex h-8 w-full cursor-text items-center overflow-hidden whitespace-pre text-text-primary"
            >
              <span className="truncate">
                <Colored text={shown.replaceAll("\n", " ")} />
              </span>
            </span>
          )}
          {typing && <span aria-hidden className="block" style={{ height: Math.max(32, lines * 16 + 16) }} />}
        </div>
      </div>
    </div>
  );
}
