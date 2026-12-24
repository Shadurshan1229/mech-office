import { useRef, useState } from "react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  Highlighter,
  Image as ImageIcon,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link,
  List,
  ListOrdered,
  PanelLeft,
  Plus,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  Table,
  Underline,
  Undo2,
  UnfoldVertical,
  type LucideIcon,
} from "lucide-react";
import {
  DocxEditor,
  prepareImageBytes,
  useDocxEditor,
  useEditorCommand,
  useEditorState,
  useEditorValueCommand,
  useFontFamily,
  useParagraphStyle,
  useZoom,
} from "@docx-editor.dev/react";
import { Select } from "../../components/Select";
import { useUi } from "../../store/ui";
import { ColorMenu } from "../office/ColorMenu";
import { FONTS, withValue } from "../office/fonts";
import { Menu, TableMenu, type MenuEntry } from "../office/Menu";
import { ToolButton, ToolRow, ToolSep } from "../office/OfficeBar";

type Slot = Parameters<typeof useEditorCommand>[0];

/** A tool that is one command of the editor. */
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

const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72, 96];
const SPACINGS = [1, 1.15, 1.5, 2, 2.5, 3];
/** Word files know only these for highlighting. The colours are fixed by the file format. */
const HIGHLIGHTS = [
  ["yellow", "#FFFF00"], ["green", "#00FF00"], ["cyan", "#00FFFF"], ["magenta", "#FF00FF"], ["red", "#FF0000"],
  ["blue", "#0000FF"], ["darkYellow", "#808000"], ["darkGreen", "#008000"], ["darkCyan", "#008080"], ["darkMagenta", "#800080"],
  ["darkRed", "#800000"], ["darkBlue", "#000080"], ["lightGray", "#C0C0C0"], ["darkGray", "#808080"], ["black", "#000000"],
].map(([name, color]) => ({ name: name!, color: color! }));
/** Word files count font sizes in halves of a point. */
const HALF = 2;

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function Style() {
  const { value, options, setValue } = useParagraphStyle();
  const shown = options.map((o) => ({ value: o.styleId, label: sentence(o.name) }));
  if (value && !shown.some((o) => o.value === value)) shown.unshift({ value, label: value });
  return <Select label="Style" className="w-36" value={value ?? ""} options={value ? shown : [{ value: "", label: "Mixed" }, ...shown]} onChange={(v) => v && setValue(v)} />;
}

function Font() {
  const { value, options, setValue } = useFontFamily();
  const shown = withValue([...options, ...FONTS], value).map((f) => ({ value: f, label: f }));
  return <Select label="Font" className="w-40" value={value ?? ""} options={value ? shown : [{ value: "", label: "Mixed" }, ...shown]} onChange={(v) => v && setValue(v)} />;
}

function Size() {
  const { value: halves, execute } = useEditorValueCommand("font.size");
  const value = halves === null ? null : halves / HALF;
  const shown = withValue(SIZES, value).map((s) => ({ value: s, label: String(s) }));
  return <Select label="Size" className="w-16" value={value ?? 0} options={value === null ? [{ value: 0, label: "-" }, ...shown] : shown} onChange={(v) => void (v && execute(v * HALF))} />;
}

const hex = (color: string | null) => (color === null ? null : /^[0-9a-f]{6}$/i.test(color) ? `#${color}` : color);

function Colors() {
  const color = useEditorValueCommand("text.color");
  const highlight = useEditorValueCommand("text.highlight");
  return (
    <>
      <ColorMenu label="Text colour" icon={Baseline} value={hex(color.value)} disabled={!color.isEnabled} onPick={(c) => void (c && color.execute(c))} />
      <ColorMenu
        label="Highlight"
        icon={Highlighter}
        colors={HIGHLIGHTS}
        none="No highlight"
        value={HIGHLIGHTS.find((h) => h.name === highlight.value)?.color ?? null}
        disabled={!highlight.isEnabled}
        onPick={(c) => void highlight.execute(c ?? "none")}
      />
    </>
  );
}

function Spacing() {
  const { value, execute, isEnabled } = useEditorValueCommand("list.lineSpacing");
  return (
    <Menu
      label="Line spacing"
      icon={UnfoldVertical}
      disabled={!isEnabled}
      entries={SPACINGS.map((s) => ({ label: s.toFixed(2).replace(/0$/, ""), checked: value === s, run: () => void execute(s) }))}
    />
  );
}

/** Reads a picture and puts it at the cursor, never wider than the text. */
function Picture() {
  const editor = useDocxEditor();
  const input = useRef<HTMLInputElement>(null);
  const editable = useEditorState((s) => s.editable);
  const insert = async (file: File) => {
    const fail = (why: string) => useUi.getState().showNotice(`${file.name} was not inserted: ${why}`);
    const picture = await prepareImageBytes(new Uint8Array(await file.arrayBuffer()));
    if (!picture.ok || !editor) return fail("this is not a PNG, JPG, GIF or TIFF picture, or it is too large.");
    const page = editor.getPageGeometry()[Math.max(editor.getCurrentPage() - 1, 0)];
    const room = page ? page.contentBox : null;
    const shrink = room ? Math.min(1, room.width / picture.widthPoints, room.height / picture.heightPoints) : 1;
    const done = await editor.executeImageCommand({
      type: "insertImage",
      data: picture.bytes,
      mime: picture.mime,
      widthPoints: picture.widthPoints * shrink,
      heightPoints: picture.heightPoints * shrink,
      title: file.name,
    });
    if (!done.ok) fail(done.reason);
    editor.focus();
  };
  return (
    <>
      <ToolButton label="Insert a picture" icon={ImageIcon} disabled={!editable} onClick={() => input.current?.click()} />
      <input
        ref={input}
        type="file"
        hidden
        accept=".png,.jpg,.jpeg,.gif,.tif,.tiff"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void insert(file);
        }}
      />
    </>
  );
}

/** Everything that goes into a document besides text, pictures, links and tables. */
const INSERT: ([Slot, string] | "line")[] = [
  ["insert.pageBreak", "Page break"],
  ["insert.sectionBreakNextPage", "Section break"],
  "line",
  ["insert.header", "Header"],
  ["insert.footer", "Footer"],
  ["insert.pageNumbers", "Page numbers"],
  ["insert.watermark", "Watermark"],
  "line",
  ["insert.toc", "Table of contents"],
  ["insert.refreshToc", "Update the table of contents"],
  ["insert.footnote", "Footnote"],
  ["insert.endnote", "Endnote"],
  ["insert.bookmark", "Bookmark"],
  "line",
  ["insert.textBox", "Text box"],
  "line",
  ["file.pageSetup", "Page size and margins"],
  ["paragraph.dialog", "Paragraph settings"],
];
const INSERT_SLOTS = INSERT.filter((e) => e !== "line");

/** These open a window, which is ours to keep. */
const WINDOWS = {
  "file.pageSetup": DocxEditor.PageSetupDialog,
  "insert.pageNumbers": DocxEditor.PageNumbersDialog,
  "insert.watermark": DocxEditor.WatermarkDialog,
};
type WindowSlot = keyof typeof WINDOWS;

function Insert() {
  const [open, setOpen] = useState<WindowSlot | null>(null);
  const editable = useEditorState((s) => s.editable);
  const Window = open && WINDOWS[open];
  // The list never changes, so the order of the hooks stays the same.
  const commands = INSERT_SLOTS.map(([slot]) => useEditorCommand(slot));
  const entries = INSERT.map((entry): MenuEntry => {
    if (entry === "line") return entry;
    if ((entry[0] as string) in WINDOWS) return { label: entry[1], disabled: !editable, run: () => setOpen(entry[0] as WindowSlot) };
    const command = commands[INSERT_SLOTS.indexOf(entry)]!;
    return { label: entry[1], disabled: !command.isEnabled, hint: command.disabledReason, run: () => void command.execute() };
  });
  return (
    <>
      <Menu label="Insert and page" icon={Plus} text="Insert" align="right" entries={entries} />
      {Window && <Window open onClose={() => setOpen(null)} />}
    </>
  );
}

/** Appears while the cursor is in a table. */
export function TableTools() {
  const editor = useDocxEditor();
  const inside = useEditorState((s) => s.table !== null);
  const fill = useEditorCommand("table.cellFill");
  if (!inside || !editor) return null;
  const run = (command: Parameters<typeof editor.exec>[0]) => () => void editor.exec(command);
  const entry = (label: string, command: Parameters<typeof editor.exec>[0]): MenuEntry => ({ label, disabled: !editor.can(command).ok, run: run(command) });
  return (
    <>
      <ToolSep />
      <Menu
        label="Table"
        text="Table"
        entries={[
          entry("Row above", { type: "insertRow", where: "above" }),
          entry("Row below", { type: "insertRow", where: "below" }),
          entry("Column left", { type: "insertColumn", where: "left" }),
          entry("Column right", { type: "insertColumn", where: "right" }),
          "line",
          entry("Merge cells", { type: "mergeCells" }),
          entry("Repeat the first row on every page", { type: "toggleHeaderRow" }),
          "line",
          entry("Delete row", { type: "deleteRow" }),
          entry("Delete column", { type: "deleteColumn" }),
          entry("Delete table", { type: "deleteTable" }),
        ]}
      />
      <ColorMenu
        label="Cell colour"
        icon={Table}
        value={null}
        none="No colour"
        disabled={!fill.isEnabled}
        onPick={(c) => void editor.exec({ type: "setCellFill", color: c === null ? null : { kind: "hex", value: c.slice(1) } })}
      />
    </>
  );
}

function InsertTable() {
  const editor = useDocxEditor();
  const command = useEditorCommand("table.insert");
  return (
    <TableMenu
      icon={Table}
      disabled={!command.isEnabled}
      onPick={(rows, cols) => {
        editor?.surface?.insertTable(rows, cols);
        editor?.focus();
      }}
    />
  );
}

export function WriteZoom() {
  const { zoom, levels, setZoom, fitToWidth, isFit } = useZoom();
  return (
    <Menu
      label="Zoom"
      align="right"
      text={`${Math.round(zoom * 100)}%`}
      entries={[
        { label: "Fit to width", checked: isFit, run: fitToWidth },
        "line",
        ...levels.map((l): MenuEntry => ({ label: `${Math.round(l * 100)}%`, checked: !isFit && Math.abs(l - zoom) < 0.005, run: () => setZoom(l) })),
      ]}
    />
  );
}

export function WriteTools({ outline, onOutline }: { outline: boolean; onOutline: () => void }) {
  return (
    <ToolRow>
      <ToolButton label="Outline" icon={PanelLeft} pressed={outline} onClick={onOutline} />
      <ToolSep />
      <Tool slot="history.undo" label="Undo" icon={Undo2} />
      <Tool slot="history.redo" label="Redo" icon={Redo2} />
      <ToolSep />
      <span className="flex items-center gap-1.5">
        <Style />
        <Font />
        <Size />
      </span>
      <ToolSep />
      <Tool slot="text.bold" label="Bold" icon={Bold} toggle />
      <Tool slot="text.italic" label="Italic" icon={Italic} toggle />
      <Tool slot="text.underline" label="Underline" icon={Underline} toggle />
      <Tool slot="text.strike" label="Strikethrough" icon={Strikethrough} toggle />
      <Colors />
      <Tool slot="format.clear" label="Remove formatting" icon={RemoveFormatting} />
      <ToolSep />
      <Tool slot="alignment.left" label="Align left" icon={AlignLeft} toggle />
      <Tool slot="alignment.center" label="Centre" icon={AlignCenter} toggle />
      <Tool slot="alignment.right" label="Align right" icon={AlignRight} toggle />
      <Tool slot="alignment.justify" label="Justify" icon={AlignJustify} toggle />
      <Spacing />
      <ToolSep />
      <Tool slot="list.bullet" label="Bullet list" icon={List} toggle />
      <Tool slot="list.numbered" label="Numbered list" icon={ListOrdered} toggle />
      <Tool slot="list.outdent" label="Less indent" icon={IndentDecrease} />
      <Tool slot="list.indent" label="More indent" icon={IndentIncrease} />
      <ToolSep />
      <Tool slot="text.link" label="Link" icon={Link} />
      <Picture />
      <InsertTable />
      <Insert />
    </ToolRow>
  );
}
