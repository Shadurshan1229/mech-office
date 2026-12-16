import { EditorSelection, type ChangeSpec, type EditorState, type SelectionRange } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";

/** What the format buttons and shortcuts do. Each one can be undone in one step. */

/** Puts `mark` around the selection, or takes it away when it is there. */
const around =
  (mark: string): Command =>
  (view) => {
    const { state } = view;
    const size = mark.length;
    view.dispatch(
      state.changeByRange((range) => {
        const { from, to } = range;
        const inside = state.sliceDoc(from, to);
        if (inside.length >= size * 2 && inside.startsWith(mark) && inside.endsWith(mark) && !inside.startsWith(mark + mark[0])) {
          const changes = [{ from, to: from + size }, { from: to - size, to }];
          return { changes, range: EditorSelection.range(from, to - size * 2) };
        }
        const outside = state.sliceDoc(from - size, from) === mark && state.sliceDoc(to, to + size) === mark;
        // One * beside another belongs to bold text, not to italic.
        const longer = state.sliceDoc(from - size - 1, from - size) === mark[0];
        if (outside && !longer) {
          const changes = [{ from: from - size, to: from }, { from: to, to: to + size }];
          return { changes, range: EditorSelection.range(from - size, to - size) };
        }
        const changes = [{ from, insert: mark }, { from: to, insert: mark }];
        return { changes, range: EditorSelection.range(from + size, to + size) };
      }),
      { userEvent: "input", scrollIntoView: true },
    );
    return true;
  };

/** Changes the starts of lines. A cursor at the start of a line goes behind the new mark, ready to type. */
function changeLines(view: EditorView, spec: ChangeSpec[]): void {
  const { state } = view;
  const changes = state.changes(spec);
  const { anchor, head } = state.selection.main;
  view.dispatch({
    changes,
    selection: { anchor: changes.mapPos(anchor, 1), head: changes.mapPos(head, 1) },
    userEvent: "input",
    scrollIntoView: true,
  });
}

function selectedLines(state: EditorState, range: SelectionRange) {
  const lines = [];
  for (let at = state.doc.lineAt(range.from); ; at = state.doc.line(at.number + 1)) {
    lines.push(at);
    if (at.to >= range.to) return lines;
  }
}

const LIST = /^(\s*)(?:[-*+] \[[ xX]\] |[-*+] |\d+[.)] )/;

/** Starts the selected lines with a list mark, or takes it away when all of them have it. */
const listOf =
  (kind: "bullet" | "number" | "task"): Command =>
  (view) => {
    const { state } = view;
    const lines = selectedLines(state, state.selection.main).filter((line, _, all) => all.length === 1 || line.text.trim() !== "");
    const has = { bullet: /^\s*[-*+] (?!\[[ xX]\] )/, number: /^\s*\d+[.)] /, task: /^\s*[-*+] \[[ xX]\] / }[kind];
    const remove = lines.every((line) => has.test(line.text));
    const changes: ChangeSpec[] = lines.map((line, i) => {
      const found = LIST.exec(line.text);
      const indent = found?.[1] ?? /^\s*/.exec(line.text)![0];
      const mark = remove ? "" : { bullet: "- ", number: `${i + 1}. `, task: "- [ ] " }[kind];
      return { from: line.from, to: line.from + (found?.[0] ?? indent).length, insert: indent + mark };
    });
    changeLines(view, changes);
    return true;
  };

const quote: Command = (view) => {
  const { state } = view;
  const lines = selectedLines(state, state.selection.main);
  const remove = lines.every((line) => /^> ?/.test(line.text));
  const changes = lines.map(({ from, text }) => (remove ? { from, to: from + /^> ?/.exec(text)![0].length } : { from, insert: "> " }));
  changeLines(view, changes);
  return true;
};

/** Text, then #, ##, ### and text again. */
const heading: Command = (view) => {
  const { state } = view;
  const changes = selectedLines(state, state.selection.main).map((line) => {
    const mark = /^(#{1,6})\s+/.exec(line.text);
    const level = mark ? mark[1]!.length : 0;
    return { from: line.from, to: line.from + (mark?.[0].length ?? 0), insert: level >= 3 ? "" : `${"#".repeat(level + 1)} ` };
  });
  changeLines(view, changes);
  return true;
};

/** [text](address). The part that is still missing is selected. */
const link: Command = (view) => {
  const { state } = view;
  const { from, to } = state.selection.main;
  const chosen = state.sliceDoc(from, to);
  const isAddress = /^(https?:\/\/|mailto:|www\.)\S+$/i.test(chosen);
  const [text, address] = isAddress ? ["text", chosen] : [chosen || "text", "https://"];
  const start = isAddress || !chosen ? from + 1 : from + text.length + 3;
  view.dispatch({
    changes: { from, to, insert: `[${text}](${address})` },
    selection: { anchor: start, head: start + (isAddress || !chosen ? text : address).length },
    userEvent: "input",
    scrollIntoView: true,
  });
  return true;
};

/** Inserts a block with empty lines around it. `select` is the part to write over first. */
export function insertBlock(view: EditorView, block: string, select = ""): void {
  const { state } = view;
  const { from, to } = state.selection.main;
  const before = state.sliceDoc(Math.max(from - 2, 0), from);
  const after = state.sliceDoc(to, to + 2);
  const start = from === 0 || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const end = after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const anchor = from + start.length + (select ? block.indexOf(select) : block.length);
  view.dispatch({
    changes: { from, to, insert: start + block + end },
    selection: { anchor, head: anchor + select.length },
    userEvent: "input",
    scrollIntoView: true,
  });
}

const table: Command = (view) => {
  insertBlock(view, "| Column 1 | Column 2 |\n| --- | --- |\n| Text | Text |", "Column 1");
  return true;
};

/** `code` in a line, or a block around whole lines. */
const code: Command = (view) => {
  const { state } = view;
  const { from, to } = state.selection.main;
  const chosen = state.sliceDoc(from, to);
  const emptyLine = state.doc.lineAt(from).text.trim() === "";
  if (!chosen.includes("\n") && !emptyLine) return around("`")(view);
  // A longer fence when the code has one itself.
  const longest = Math.max(2, ...[...chosen.matchAll(/`{3,}/g)].map(([run]) => run.length));
  const fence = "`".repeat(longest + 1);
  insertBlock(view, `${fence}\n${chosen.replace(/\n$/, "")}\n${fence}`);
  if (!chosen) view.dispatch({ selection: { anchor: view.state.selection.main.head - fence.length - 1 } });
  return true;
};

export const FORMAT = {
  bold: around("**"),
  italic: around("*"),
  strike: around("~~"),
  heading,
  bullet: listOf("bullet"),
  number: listOf("number"),
  task: listOf("task"),
  quote,
  link,
  table,
  code,
} satisfies Record<string, Command>;
