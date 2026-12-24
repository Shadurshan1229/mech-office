import { TOOL_KEYS } from "../../lib/keys";
import { MOD_LABEL } from "../../shell/platform";
import { TILE_TOOL, TOOL_GROUPS } from "../launcher/tools";
import { Group, Row } from "./parts";

type Shortcut = { name: string; keys: string[][]; hint?: string };

const mod = (...keys: string[]) => [MOD_LABEL, ...keys];

const GROUPS: { label: string; shortcuts: Shortcut[] }[] = [
  {
    label: "EVERYWHERE",
    shortcuts: [
      { name: "Open files", keys: [mod("O")] },
      { name: "Close tab", keys: [mod("W")] },
      { name: "Next tab, previous tab", keys: [["CTRL", "TAB"], ["CTRL", "SHIFT", "TAB"]] },
      { name: "Home", keys: [mod("1")] },
      { name: "PDF tools", keys: [mod("2")] },
      { name: "Preview a file", keys: [mod("3")] },
      { name: "Markdown", keys: [mod("4")] },
      { name: "Write, Grid, Deck", keys: [mod("5"), mod("6"), mod("7")] },
      { name: "Settings", keys: [mod(",")] },
    ],
  },
  {
    label: "TOOLS",
    shortcuts: [
      { name: "Pages", keys: [[TOOL_KEYS.pages]], hint: "With a document open." },
      ...TOOL_GROUPS.flatMap((g) => g.tools)
        .filter((t) => TILE_TOOL[t.id])
        .map((t) => ({ name: t.name, keys: [[t.key]] })),
    ],
  },
  {
    label: "VIEWING",
    shortcuts: [
      { name: "Zoom in, zoom out", keys: [mod("+"), mod("-")] },
      { name: "Zoom to 100%", keys: [mod("0")] },
      { name: "Compare with the original", keys: [["SPACE"]], hint: "Hold it in Compress." },
    ],
  },
  {
    label: "PREVIEW",
    shortcuts: [
      { name: "Close the preview", keys: [["ESC"]] },
      { name: "Copy a cell", keys: [mod("C")], hint: "In Excel and CSV files." },
    ],
  },
  {
    label: "WRITE, GRID AND DECK",
    shortcuts: [
      { name: "New document", keys: [mod("N")] },
      { name: "Save, save as", keys: [mod("S"), mod("SHIFT", "S")], hint: "The file you opened never changes. Saving makes a copy." },
      { name: "Export", keys: [mod("E")] },
      { name: "Bold, italic, underline", keys: [mod("B"), mod("I"), mod("U")] },
      { name: "Undo, redo", keys: [mod("Z"), mod("Y")] },
      { name: "Edit a cell", keys: [["F2"]], hint: "In Grid. Typing starts a new entry." },
      { name: "Present, stop", keys: [["F5"], ["ESC"]], hint: "In Deck." },
    ],
  },
  {
    label: "MARKDOWN",
    shortcuts: [
      { name: "New document", keys: [mod("N")] },
      { name: "Save, save as", keys: [mod("S"), mod("SHIFT", "S")] },
      { name: "Export", keys: [mod("E")] },
      { name: "Bold, italic, link", keys: [mod("B"), mod("I"), mod("K")] },
      { name: "Find and replace", keys: [mod("F")] },
      { name: "Undo, redo", keys: [mod("Z"), mod("Y")] },
    ],
  },
  {
    label: "MERGE AND ORGANIZE",
    shortcuts: [
      { name: "Save as", keys: [mod("S")] },
      { name: "Undo, redo", keys: [mod("Z"), mod("Y")] },
      { name: "Select all pages", keys: [mod("A")] },
      { name: "Move selected pages", keys: [["ALT", "←"], ["ALT", "→"]] },
      { name: "Delete selected pages", keys: [["DELETE"]] },
    ],
  },
];

function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="flex gap-1">
      {keys.map((key) => (
        <kbd key={key} className="t-mono-caps flex h-6 min-w-6 items-center justify-center border border-border-default bg-bg-raised px-1.5 text-text-primary">
          {key}
        </kbd>
      ))}
    </span>
  );
}

export function ShortcutsPage() {
  return GROUPS.map((group) => (
    <Group key={group.label} label={group.label}>
      {group.shortcuts.map(({ name, keys, hint }) => (
        <Row key={name} title={name} hint={hint}>
          <span className="flex gap-3">
            {keys.map((combo) => (
              <Keys key={combo.join()} keys={combo} />
            ))}
          </span>
        </Row>
      ))}
    </Group>
  ));
}
