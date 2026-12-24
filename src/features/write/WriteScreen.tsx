import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FileX, Search } from "lucide-react";
import {
  DocxEditor,
  useDocumentOutline,
  useDocumentSearch,
  useDocxEditor,
  useEditorEvent,
  useEditorState,
  useZoom,
} from "@docx-editor.dev/react";
import { Button } from "../../components/Button";
import { exportOffice, saveOffice, writeOfficeDraft } from "../../lib/officeFile";
import { countWords } from "../../lib/words";
import { IS_MAC } from "../../shell/platform";
import { registerEditor, useOffice, type OfficeDoc } from "../../store/office";
import { Message } from "../preview/Message";
import { ExportWindow, type ExportFormat } from "../office/ExportWindow";
import { FindPanel } from "../office/FindPanel";
import { OfficeBar, ToolSep, useOfficeKeys } from "../office/OfficeBar";
import type { EditorProps } from "../office/OfficeLayer";
import { pagesToPdf } from "../office/pagesPdf";
import { useOfficeBytes } from "../office/useOfficeBytes";
import { blankDocument } from "./blank";
import { drawPages, type Editor } from "./drawPages";
import { TableTools, WriteTools, WriteZoom } from "./WriteTools";
import "./write.css";

/** No font files of the editor: it would load them from an address, and the CSP allows none. */
const NO_FONTS = [] as const;

/** Tells the store what changed, how to save, and what the status bar shows. */
function Wiring({ doc }: { doc: OfficeDoc }) {
  const editor = useDocxEditor();
  const page = useEditorState((s) => s.page, (a, b) => a.current === b.current && a.total === b.total);
  const { zoom } = useZoom();
  const [words, setWords] = useState(0);
  const timer = useRef<number>(undefined);
  const count = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setWords(editor?.getParagraphs().reduce((n, p) => n + countWords(p.text), 0) ?? 0), 400);
  }, [editor]);

  useEditorEvent("change", (change) => {
    count();
    if (!change.source) useOffice.getState().changed(doc.id);
  });
  useEffect(() => {
    count();
    return () => window.clearTimeout(timer.current);
  }, [count]);
  useEffect(() => {
    if (!editor) return;
    const content = async () => new Uint8Array(await editor.save());
    return registerEditor(doc.id, {
      save: async (path, expected) => saveOffice(path, await content(), expected),
      draft: async (id) => writeOfficeDraft(id, await content()),
    });
  }, [editor, doc.id]);
  useEffect(() => {
    const meta = `PAGE ${page.current} / ${page.total}   ·   ${words.toLocaleString("en-US")} ${words === 1 ? "WORD" : "WORDS"}`;
    useOffice.getState().setFacts(doc.id, meta, `${Math.round(zoom * 100)}%`);
  }, [doc.id, page, words, zoom]);
  return null;
}

/** The headings of the document (Figma 77:985). */
function Outline() {
  const { items, selectedBlockId, goTo, isEmpty } = useDocumentOutline();
  return (
    <nav aria-label="Outline" className="flex w-55 shrink-0 flex-col gap-2 overflow-y-auto bg-bg-base px-3.5 py-3">
      <h2 className="t-mono-caps m-0 text-text-secondary">OUTLINE</h2>
      {isEmpty && <p className="t-body-sm m-0 text-text-secondary">Headings of the document appear here. Give a line the style Heading 1.</p>}
      <div className="flex flex-col">
        {items.map(({ heading, depth }) => (
          <button
            key={heading.blockId}
            type="button"
            title={heading.text}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => goTo(heading.blockId)}
            ref={(el) => void (el && (el.style.paddingLeft = `${8 + Math.min(depth, 5) * 12}px`))}
            className={`t-body-sm shrink-0 truncate py-1.5 pr-2 text-left hover:bg-bg-hover ${
              heading.blockId === selectedBlockId ? "bg-bg-hover text-text-primary" : "text-text-secondary"
            }`}
          >
            {heading.text || "Empty heading"}
          </button>
        ))}
      </div>
    </nav>
  );
}

function Find({ onClose }: { onClose: () => void }) {
  const search = useDocumentSearch();
  const editor = useDocxEditor();
  const close = () => {
    search.clear();
    onClose();
    editor?.focus();
  };
  return (
    <FindPanel
      query={search.query}
      onQuery={search.setQuery}
      at={search.activeIndex}
      count={search.matches.length}
      more={search.truncated}
      matchCase={search.matchCase}
      onMatchCase={search.setMatchCase}
      onNext={() => void search.next()}
      onPrevious={() => void search.previous()}
      onReplace={(text) => void search.replace(text)}
      onReplaceAll={(text) => void search.replaceAll(text)}
      onClose={close}
    />
  );
}

export function WriteScreen({ doc, active }: EditorProps) {
  const { bytes, error } = useOfficeBytes(doc, blankDocument);
  const [failure, setFailure] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [finding, setFinding] = useState(false);
  const [outline, setOutline] = useState(() => window.innerWidth >= 1080);
  const instance = useRef<Editor>(null);
  const openExport = useCallback(() => setExporting(true), []);
  useOfficeKeys(doc, active, openExport);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(IS_MAC ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey || !["f", "h"].includes(e.key.toLowerCase())) return;
      if (IS_MAC && e.key.toLowerCase() === "h") return;
      e.preventDefault();
      e.stopPropagation();
      setFinding(true);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active]);

  const formats = useMemo<ExportFormat[]>(
    () => [
      {
        id: "pdf",
        label: "PDF",
        hint: "The pages as they are here.",
        extension: "pdf",
        kind: "PDF",
        run: async (jobId, outPath) => pagesToPdf(jobId, doc.name, "word", await drawPages(instance.current!), outPath),
      },
      {
        id: "md",
        label: "Markdown",
        hint: "Headings, lists, tables, links and emphasis as plain text. Pictures and colours are left out.",
        extension: "md",
        kind: "Markdown",
        run: async (jobId, outPath) => {
          const { wordToMarkdown } = await import("./toMarkdown");
          const text = await wordToMarkdown(new Uint8Array(await instance.current!.save()));
          return exportOffice(jobId, outPath, new TextEncoder().encode(text));
        },
      },
    ],
    [doc.name],
  );

  const problem = error ?? failure;
  if (problem !== null) return <Message icon={FileX} title="This document could not be opened" text={problem} error />;
  if (bytes === null) return null;
  return (
    <DocxEditor.Root
      document={bytes}
      fonts={NO_FONTS}
      mode="edit"
      locale="en"
      measurementUnit="cm"
      colorMode="light"
      onReady={(editor) => {
        instance.current = editor as Editor;
      }}
    >
      <Wiring doc={doc} />
      <Watch onFailure={setFailure} />
      <div className="flex min-w-0 flex-1 flex-col gap-px bg-border-default">
        <OfficeBar doc={doc} onExport={openExport}>
          <ToolSep />
          <Button variant="ghost" icon={Search} onClick={() => setFinding(!finding)}>
            Find
          </Button>
          <WriteZoom />
          <TableTools />
        </OfficeBar>
        <WriteTools outline={outline} onOutline={() => setOutline(!outline)} />
        <div className="flex min-h-0 flex-1 gap-px">
          {outline && <Outline />}
          <div className="relative flex min-w-0 flex-1 flex-col bg-bg-raised">
            {finding && <Find onClose={() => setFinding(false)} />}
            <DocxEditor.Viewport className="min-h-0 flex-1">
              <DocxEditor.Content />
              <DocxEditor.HeaderFooterChrome />
              <DocxEditor.NotesChrome />
              <DocxEditor.HyperLink />
              <DocxEditor.ContextMenu />
              <DocxEditor.TableMenu />
            </DocxEditor.Viewport>
            <DocxEditor.RefusalNotice />
          </div>
        </div>
      </div>
      {exporting && <ExportWindow doc={doc} formats={formats} onClose={() => setExporting(false)} />}
    </DocxEditor.Root>
  );
}

/** A file that the editor refuses. */
function Watch({ onFailure }: { onFailure: (text: string) => void }) {
  const failure = useEditorState((s) => s.openFailure ?? null);
  useEffect(() => {
    if (failure) onFailure(`The file is damaged, protected with a password, or not a Word document. ${failure.reason ?? ""}`.trim());
  }, [failure, onFailure]);
  return null;
}
