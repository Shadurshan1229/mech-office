import {
  AlignCenter, AlignLeft, AlignRight, Baseline, Bold, ChartColumn, Highlighter, Image as ImageIcon, IndentDecrease, IndentIncrease, Italic, Layers, Link, List,
  ListOrdered, MoveUpRight, NotebookText, PanelRight, Plus, Redo2, Square, Table, Type, Underline, Undo2, type LucideIcon,
} from "lucide-react";
import { useRef } from "react";
import { LayoutGallery, useEditorCommand, useEditorState, useEditorValueCommand, useNotesPane, usePptxEditor, useZoom } from "@pptx-editor.dev/react";
import { useUi } from "../../store/ui";
import { ColorMenu } from "../office/ColorMenu";
import { Menu, Popover, TableMenu, type MenuEntry } from "../office/Menu";
import { ToolButton, ToolRow, ToolSep } from "../office/OfficeBar";
import type { Editor } from "./drawSlides";

type Slot = Parameters<typeof useEditorCommand>[0];
type Command = Parameters<Editor["exec"]>[0];

function Tool({ slot, label, icon, toggle }: { slot: Slot; label: string; icon: LucideIcon; toggle?: boolean }) {
  const command = useEditorCommand(slot);
  return (
    <ToolButton
      label={label}
      icon={icon}
      pressed={toggle ? command.isActive : undefined}
      disabled={!command.isEnabled}
      hint={command.disabledReason}
      onClick={() => void command.execute()}
    />
  );
}

/** A colour of the document as a colour to show. A theme colour is looked up in the theme. */
export function useShownColor(): (color: unknown) => string | null {
  const themes = useEditorState((s) => s.themeColors);
  return (color) => {
    if (typeof color === "string") return /^[0-9a-f]{6}$/i.test(color) ? `#${color}` : color;
    if (typeof color !== "object" || color === null || !("theme" in color)) return null;
    const { theme, shift = 0 } = color as { theme: string; shift?: number };
    const found = themes.flat().find((s) => s.slot === theme && s.shift === shift)?.color;
    return found ? (found.startsWith("#") ? found : `#${found}`) : null;
  };
}

const SHAPES: [preset: string, label: string][] = [
  ["rect", "Rectangle"], ["roundRect", "Rounded rectangle"], ["ellipse", "Circle"], ["triangle", "Triangle"], ["diamond", "Diamond"], ["hexagon", "Hexagon"],
  ["chevron", "Chevron"], ["rightArrow", "Arrow right"], ["leftArrow", "Arrow left"], ["upArrow", "Arrow up"], ["downArrow", "Arrow down"], ["star5", "Star"],
  ["wedgeRectCallout", "Speech bubble"], ["donut", "Ring"], ["pie", "Pie"], ["frame", "Frame"],
];
const LINES = [["line", "Line"], ["arrow", "Arrow"], ["elbow", "Bent line"], ["curved", "Curved line"]] as const;
const CHARTS = [
  ["columnClustered", "Columns"], ["columnStacked", "Stacked columns"], ["barClustered", "Bars"], ["line", "Line"], ["area", "Area"], ["pie", "Pie"], ["doughnut", "Ring"],
] as const;

/** Also a dropped file goes this way. EMU per point is 12700, and the picture is never larger than the slide. */
async function insertPicture(editor: Editor, file: File): Promise<void> {
  const fail = (why: string) => useUi.getState().showNotice(`${file.name} was not inserted: ${why}`);
  const address = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    const { slideWidth, slideHeight } = editor.snapshot();
    const emu = 9525;
    const [width, height] = [image.naturalWidth * emu, image.naturalHeight * emu];
    const shrink = Math.min(1, (slideWidth * 0.8) / width, (slideHeight * 0.8) / height);
    const done = editor.exec({ type: "insertImage", bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type, width: Math.round(width * shrink), height: Math.round(height * shrink) });
    if (!done.ok) fail("the presentation did not take it.");
    editor.focus();
  } catch {
    fail("this is not a PNG, JPG or GIF picture, or it is damaged.");
  } finally {
    URL.revokeObjectURL(address);
  }
}

function Picture() {
  const editor = usePptxEditor();
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <ToolButton label="Insert a picture" icon={ImageIcon} disabled={!editor} onClick={() => input.current?.click()} />
      <input
        ref={input}
        type="file"
        hidden
        accept=".png,.jpg,.jpeg,.gif"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file && editor) void insertPicture(editor, file);
        }}
      />
    </>
  );
}

function AddSlide() {
  const editor = usePptxEditor();
  return (
    <Popover label="Add a slide" icon={Plus} text="Slide" disabled={!editor}>
      {(close) => (
        <div className="pptx-editor max-h-[70vh] w-90 overflow-y-auto p-2">
          <LayoutGallery
            value=""
            onChange={(layoutId) => {
              close();
              editor?.exec({ type: "addSlide", layoutId });
              editor?.focus();
            }}
          />
        </div>
      )}
    </Popover>
  );
}

const MOVES = [["front", "Bring to front"], ["forward", "Bring forward"], ["backward", "Send backward"], ["back", "Send to back"]] as const;
const ALIGNS = [["left", "Align left"], ["center", "Align centre"], ["right", "Align right"], ["top", "Align top"], ["middle", "Align middle"], ["bottom", "Align bottom"]] as const;

/** Follows the selection, so the entries are on or off as they should. */
function useRun() {
  const editor = usePptxEditor();
  useEditorState((s) => s.selection);
  useEditorState((s) => s.revision);
  return (label: string, command: Command): MenuEntry => ({
    label,
    disabled: !editor?.can(command).ok,
    run: () => {
      editor?.exec(command);
      editor?.focus();
    },
  });
}

function Arrange() {
  const run = useRun();
  return (
    <Menu
      label="Arrange"
      icon={Layers}
      entries={[
        ...MOVES.map(([move, label]) => run(label, { type: "order", move })),
        "line",
        ...ALIGNS.map(([align, label]) => run(label, { type: "alignObjects", align })),
        "line",
        run("Space evenly across", { type: "distributeObjects", axis: "horizontal" }),
        run("Space evenly down", { type: "distributeObjects", axis: "vertical" }),
        "line",
        run("Group", { type: "group" }),
        run("Ungroup", { type: "ungroup" }),
        "line",
        run("Flip left to right", { type: "flipObjects", axis: "horizontal" }),
        run("Flip top to bottom", { type: "flipObjects", axis: "vertical" }),
        run("Duplicate", { type: "duplicate" }),
        run("Delete", { type: "delete" }),
      ]}
    />
  );
}

/** Appears while the cursor is in a table. */
export function DeckTable() {
  const run = useRun();
  const inside = useEditorState((s) => Boolean(s.table));
  const editor = usePptxEditor();
  if (!inside) return null;
  return (
    <>
      <ToolSep />
      <Menu
        label="Table"
        text="Table"
        entries={[
          run("Row above", { type: "insertRow", where: "above" }),
          run("Row below", { type: "insertRow", where: "below" }),
          run("Column left", { type: "insertColumn", where: "left" }),
          run("Column right", { type: "insertColumn", where: "right" }),
          "line",
          run("Merge cells", { type: "mergeCells" }),
          "line",
          run("Delete row", { type: "deleteRow" }),
          run("Delete column", { type: "deleteColumn" }),
          run("Delete table", { type: "deleteTable" }),
        ]}
      />
      <ColorMenu label="Cell colour" icon={Table} value={null} none="No colour" onPick={(color) => void editor?.exec({ type: "setCellFill", color: color?.slice(1) ?? null })} />
    </>
  );
}

function Colors() {
  const color = useEditorValueCommand("text.color");
  const highlight = useEditorValueCommand("text.highlight");
  const shown = useShownColor();
  return (
    <>
      <ColorMenu label="Text colour" icon={Baseline} value={shown(color.value)} disabled={!color.isEnabled} onPick={(c) => void (c && color.execute(c.slice(1)))} />
      <ColorMenu label="Highlight" icon={Highlighter} value={shown(highlight.value)} none="No highlight" disabled={!highlight.isEnabled} onPick={(c) => void highlight.execute(c?.slice(1) ?? null)} />
    </>
  );
}

function Align() {
  const { value, execute, isEnabled } = useEditorValueCommand("paragraph.align");
  const options = [["l", "Align left", AlignLeft], ["ctr", "Centre", AlignCenter], ["r", "Align right", AlignRight]] as const;
  return options.map(([align, label, icon]) => <ToolButton key={align} label={label} icon={icon} pressed={value === align} disabled={!isEnabled} onClick={() => void execute(align)} />);
}

export function DeckZoom() {
  const { zoom, levels, setZoom, fit, isFit } = useZoom();
  return (
    <Menu
      label="Zoom"
      align="right"
      text={isFit ? "Fit" : `${Math.round(zoom * 100)}%`}
      entries={[
        { label: "Fit", checked: isFit, run: fit },
        "line",
        ...levels.map((l): MenuEntry => ({ label: `${Math.round(l * 100)}%`, checked: !isFit && Math.abs(l - zoom) < 0.005, run: () => setZoom(l) })),
      ]}
    />
  );
}

export function DeckTools({ panel, onPanel }: { panel: boolean; onPanel: () => void }) {
  const editor = usePptxEditor();
  const notes = useNotesPane();
  const insert = (command: Command) => () => {
    editor?.exec(command);
    editor?.focus();
  };
  return (
    <ToolRow>
      <AddSlide />
      <Tool slot="history.undo" label="Undo" icon={Undo2} />
      <Tool slot="history.redo" label="Redo" icon={Redo2} />
      <ToolSep />
      <Tool slot="insert.textBox" label="Text box" icon={Type} />
      <Menu label="Shape" icon={Square} entries={SHAPES.map(([preset, label]) => ({ label, run: insert({ type: "insertShape", preset }) }))} />
      <Menu label="Line" icon={MoveUpRight} entries={LINES.map(([kind, label]) => ({ label, run: insert({ type: "insertLine", kind }) }))} />
      <Picture />
      <TableMenu icon={Table} disabled={!editor} onPick={(rows, cols) => insert({ type: "insertTable", rows, cols })()} />
      <Menu label="Chart" icon={ChartColumn} entries={CHARTS.map(([chartType, label]) => ({ label, run: insert({ type: "insertChart", chartType }) }))} />
      <ToolSep />
      <Tool slot="text.bold" label="Bold" icon={Bold} toggle />
      <Tool slot="text.italic" label="Italic" icon={Italic} toggle />
      <Tool slot="text.underline" label="Underline" icon={Underline} toggle />
      <Colors />
      <Tool slot="text.link" label="Link" icon={Link} />
      <ToolSep />
      <Align />
      <Tool slot="list.bullet" label="Bullet list" icon={List} toggle />
      <Tool slot="list.numbered" label="Numbered list" icon={ListOrdered} toggle />
      <Tool slot="list.outdent" label="Less indent" icon={IndentDecrease} />
      <Tool slot="list.indent" label="More indent" icon={IndentIncrease} />
      <ToolSep />
      <Arrange />
      <span className="flex-1" />
      <ToolButton label="Speaker notes" icon={NotebookText} pressed={notes.open} onClick={notes.toggle} />
      <ToolButton label="Settings of the selection" icon={PanelRight} pressed={panel} onClick={onPanel} />
    </ToolRow>
  );
}
