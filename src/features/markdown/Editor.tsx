import { useEffect, useRef } from "react";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { search, searchKeymap } from "@codemirror/search";
import { EditorState, Prec } from "@codemirror/state";
import { drawSelection, EditorView, highlightActiveLine, keymap, placeholder } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { useMarkdown, type MarkdownDoc } from "../../store/markdown";
import { FORMAT } from "./editing";
import { pastedMarkdown } from "./fromHtml";

const theme = EditorView.theme({
  "&": { height: "100%", color: "var(--text-primary)", backgroundColor: "var(--bg-base)", fontSize: "14px" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "24px", overflow: "auto" },
  // Lines stay readable in a wide window.
  ".cm-content": { padding: "28px 32px 40vh", caretColor: "var(--text-signal)", maxWidth: "880px", margin: "0 auto", boxSizing: "border-box" },
  ".cm-line": { padding: "0" },
  ".cm-cursor": { borderLeftColor: "var(--text-signal)", borderLeftWidth: "2px" },
  ".cm-activeLine": { backgroundColor: "transparent" },
  ".cm-placeholder": { color: "var(--text-muted)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": {
    backgroundColor: "var(--bg-signal-subtle)",
  },
  ".cm-searchMatch": { backgroundColor: "var(--bg-warning-subtle)", outline: "1px solid var(--border-warning)" },
  ".cm-searchMatch-selected": { backgroundColor: "var(--bg-signal-subtle)", outline: "1px solid var(--border-signal)" },
  ".cm-panels": { backgroundColor: "var(--bg-raised)", color: "var(--text-primary)" },
  ".cm-panels.cm-panels-top": { border: "1px solid var(--border-default)" },
  ".cm-panel.cm-search": { padding: "10px 40px 10px 12px", display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center", fontFamily: "var(--font-grotesk)" },
  ".cm-panel.cm-search br": { flexBasis: "100%", height: "0", content: "''" },
  ".cm-panel.cm-search label": { fontSize: "12px", display: "inline-flex", alignItems: "center", gap: "4px", margin: "0 4px", color: "var(--text-secondary)" },
  ".cm-panel.cm-search input[type=checkbox]": { accentColor: "var(--bg-signal)", margin: "0" },
  ".cm-textfield": {
    fontFamily: "var(--font-mono)", fontSize: "12px", width: "200px", margin: "0", padding: "6px 8px", borderRadius: "0",
    border: "1px solid var(--border-default)", backgroundColor: "var(--bg-base)", color: "var(--text-primary)",
  },
  ".cm-textfield:focus": { outline: "none", borderColor: "var(--border-signal)" },
  ".cm-button": {
    fontFamily: "var(--font-grotesk)", fontSize: "12px", fontWeight: "600", margin: "0", padding: "6px 10px", borderRadius: "0",
    border: "1px solid var(--border-default)", backgroundImage: "none", backgroundColor: "transparent", color: "var(--text-primary)",
  },
  ".cm-button:hover": { backgroundColor: "var(--bg-hover)" },
  ".cm-panel.cm-search [name=close]": { top: "10px", right: "12px", fontSize: "20px", color: "var(--text-secondary)", cursor: "default" },
});

const colours = HighlightStyle.define([
  { tag: tags.heading, color: "var(--text-primary)", fontWeight: "700" },
  { tag: tags.strong, fontWeight: "700" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: tags.link, color: "var(--text-signal)" },
  { tag: tags.url, color: "var(--text-info)" },
  { tag: [tags.monospace, tags.labelName], color: "var(--text-success)" },
  { tag: tags.quote, color: "var(--text-secondary)" },
  { tag: [tags.processingInstruction, tags.contentSeparator, tags.meta, tags.comment], color: "var(--text-muted)" },
  { tag: [tags.tagName, tags.attributeName, tags.atom], color: "var(--text-info)" },
]);

/** Copied rich text arrives as Markdown. With Shift, the system pastes plain text by itself. */
const pasteRich = EditorView.domEventHandlers({
  paste: (event, view) => {
    const html = event.clipboardData?.getData("text/html");
    const text = html ? pastedMarkdown(html) : null;
    if (!text) return false;
    view.dispatch(view.state.replaceSelection(text), { userEvent: "input.paste", scrollIntoView: true });
    event.preventDefault();
    return true;
  },
});

/** Text, selection and undo steps of documents that are not in front. */
const states = new Map<string, EditorState>();

/** The editor in front, for the format buttons. */
export const front: { view: EditorView | null } = { view: null };

function start(doc: MarkdownDoc, key: string): EditorState {
  const { docs, setText } = useMarkdown.getState();
  for (const known of states.keys()) if (!docs.some((d) => known.startsWith(d.id))) states.delete(known);
  const kept = states.get(key);
  if (kept) return kept;
  return EditorState.create({
    doc: doc.text,
    extensions: [
      Prec.high(
        keymap.of([
          { key: "Mod-b", run: FORMAT.bold },
          { key: "Mod-i", run: FORMAT.italic },
          { key: "Mod-k", run: FORMAT.link },
        ]),
      ),
      markdown({ base: markdownLanguage }),
      syntaxHighlighting(colours),
      history(),
      drawSelection(),
      highlightActiveLine(),
      search({ top: true }),
      indentUnit.of("  "),
      keymap.of([...searchKeymap, ...historyKeymap, ...defaultKeymap, indentWithTab]),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ "aria-label": "Markdown text", spellcheck: "true" }),
      placeholder("Start writing"),
      pasteRich,
      theme,
      EditorView.updateListener.of((update) => {
        if (update.docChanged) setText(doc.id, update.state.doc.toString());
      }),
    ],
  });
}

/**
 * CodeMirror writes its own style tag, which the CSP blocks. In a shadow root it uses style
 * sheets made by script instead, so the CSP can stay as it is (ADR-017).
 */
export function Editor({ doc, onScroll }: { doc: MarkdownDoc; onScroll: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const scrolled = useRef(onScroll);
  scrolled.current = onScroll;

  useEffect(() => {
    const root = host.current!.shadowRoot ?? host.current!.attachShadow({ mode: "open" });
    const key = `${doc.id}:${doc.loads}`;
    const view = new EditorView({ state: start(doc, key), parent: root, root });
    const tell = () => scrolled.current();
    view.scrollDOM.addEventListener("scroll", tell);
    front.view = view;
    view.focus();
    return () => {
      states.set(key, view.state);
      view.destroy();
      if (front.view === view) front.view = null;
    };
    // The editor owns the text while it is open. Only another document, or new text from disk, starts it again.
  }, [doc.id, doc.loads]);

  return <div ref={host} className="min-h-0 min-w-0 flex-1 overflow-hidden bg-bg-base" />;
}
