import { EditorSelection, EditorState, type TransactionSpec } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { FORMAT } from "./editing";

/** Runs a command on text in which [ and ] mark the selection, and gives back the same. */
function run(command: Command, marked: string): string {
  const anchor = marked.indexOf("«");
  const head = marked.indexOf("»") - 1;
  let state = EditorState.create({ doc: marked.replace(/[«»]/g, ""), selection: EditorSelection.single(anchor, head) });
  const view = {
    get state() {
      return state;
    },
    dispatch: (...specs: TransactionSpec[]) => void (state = state.update(...specs).state),
  };
  command(view as unknown as EditorView);
  const { from, to } = state.selection.main;
  return `${state.sliceDoc(0, from)}«${state.sliceDoc(from, to)}»${state.sliceDoc(to)}`;
}

describe("format commands", () => {
  it("puts bold and italic on and takes them off", () => {
    expect(run(FORMAT.bold, "a «word» b")).toBe("a **«word»** b");
    expect(run(FORMAT.bold, "a **«word»** b")).toBe("a «word» b");
    expect(run(FORMAT.bold, "a «**word**» b")).toBe("a «word» b");
    expect(run(FORMAT.italic, "a *«word»* b")).toBe("a «word» b");
  });
  it("does not mistake bold for italic", () => {
    expect(run(FORMAT.italic, "a **«word»** b")).toBe("a ***«word»*** b");
    expect(run(FORMAT.italic, "a «**word**» b")).toBe("a *«**word**»* b");
  });
  it("goes through the headings", () => {
    expect(run(FORMAT.heading, "«»Title")).toBe("# «»Title");
    expect(run(FORMAT.heading, "### Ti«»tle")).toBe("Ti«»tle");
  });
  it("switches between lists", () => {
    expect(run(FORMAT.bullet, "«a\n\nb»").replace(/[«»]/g, "")).toBe("- a\n\n- b");
    expect(run(FORMAT.number, "«- a\n- b»").replace(/[«»]/g, "")).toBe("1. a\n2. b");
    expect(run(FORMAT.task, "«1. a»").replace(/[«»]/g, "")).toBe("- [ ] a");
    expect(run(FORMAT.task, "«- [x] a»").replace(/[«»]/g, "")).toBe("a");
  });
  it("leaves the cursor behind a new mark", () => {
    expect(run(FORMAT.task, "«»")).toBe("- [ ] «»");
    expect(run(FORMAT.quote, "«»text")).toBe("> «»text");
  });
  it("selects the part of a link that is missing", () => {
    expect(run(FORMAT.link, "see «this»")).toBe("see [this](«https://»)");
    expect(run(FORMAT.link, "see «https://example.com»")).toBe("see [«text»](https://example.com)");
  });
  it("fences code that has a fence", () => {
    expect(run(FORMAT.code, "«```\nx\n```»").replace(/[«»]/g, "")).toBe("````\n```\nx\n```\n````\n\n");
    expect(run(FORMAT.code, "a «b» c")).toBe("a `«b»` c");
  });
});
