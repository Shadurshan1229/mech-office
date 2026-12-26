import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { FileX, Play, Search } from "lucide-react";
import { PptxEditor, useEditorEvent, useEditorState, useNotesPane, usePptxEditor, useSlideshow, useZoom } from "@pptx-editor.dev/react";
import { Button } from "../../components/Button";
import { saveOffice, writeOfficeDraft } from "../../lib/officeFile";
import { IS_MAC } from "../../shell/platform";
import { registerEditor, useOffice, type OfficeDoc } from "../../store/office";
import { Message } from "../preview/Message";
import { ExportWindow, type ExportFormat } from "../office/ExportWindow";
import { FindPanel } from "../office/FindPanel";
import { OfficeBar, ToolSep, useOfficeKeys } from "../office/OfficeBar";
import type { EditorProps } from "../office/OfficeLayer";
import { pagesToPdf } from "../office/pagesPdf";
import { useOfficeBytes } from "../office/useOfficeBytes";
import { blankDeck } from "./blank";
import { installCharts } from "./charts";
import { DeckPanel } from "./DeckPanel";
import { DeckTable, DeckTools, DeckZoom } from "./DeckTools";
import { drawSlides, useDrawnStyles, type Editor } from "./drawSlides";
import "./deck.css";

installCharts();

/** Our own find panel takes its place. */
const POPUPS = { find: false } as const;

const RATIOS: [number, string][] = [[16 / 9, "16:9"], [4 / 3, "4:3"], [16 / 10, "16:10"], [1, "1:1"], [9 / 16, "9:16"]];
const ratioName = (width: number, height: number) =>
  RATIOS.find(([r]) => Math.abs(r - width / height) < 0.01)?.[1] ?? `${(width / 360000).toFixed(1)} × ${(height / 360000).toFixed(1)} CM`;

/** Tells the store what changed, how to save, and what the status bar shows. */
function Wiring({ doc, onFailure }: { doc: OfficeDoc; onFailure: (text: string) => void }) {
  const editor = usePptxEditor();
  const at = useEditorState((s) => s.currentSlide);
  const total = useEditorState((s) => s.slides.length);
  const ratio = useEditorState((s) => ratioName(s.slideWidth, s.slideHeight));
  const { zoom, isFit } = useZoom();

  useEditorEvent("change", (_, change) => {
    if (!change.source) useOffice.getState().changed(doc.id);
  });
  useEditorEvent("openFailure", (failure) => onFailure(`The file is damaged, protected with a password, or not a PowerPoint presentation. ${failure.reason ?? ""}`.trim()));
  useEffect(() => {
    if (!editor) return;
    const content = () => {
      editor.finishOpening();
      const bytes = editor.save();
      if (!bytes) throw new Error("The presentation is not open yet.");
      return new Uint8Array(bytes);
    };
    return registerEditor(doc.id, {
      save: async (path, expected) => saveOffice(path, content(), expected),
      draft: async (id) => writeOfficeDraft(id, content()),
    });
  }, [editor, doc.id]);
  useEffect(() => {
    useOffice.getState().setFacts(doc.id, `SLIDE ${total === 0 ? 0 : at + 1} / ${total}   ·   ${ratio}`, isFit ? "FIT" : `${Math.round(zoom * 100)}%`);
  }, [doc.id, at, total, ratio, zoom, isFit]);
  return null;
}

/** Starts the show, with the whole screen for it. F5 from the first slide, Shift F5 from this one. */
function Present({ active }: { active: boolean }) {
  const { start, controller } = useSlideshow();
  const running = controller !== null;
  const editor = usePptxEditor();
  const present = useCallback(
    (from: "start" | "current") => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      start(from);
    },
    [start],
  );
  useEffect(() => {
    if (!running) return;
    const app = getCurrentWindow();
    let before = false;
    const entered = app.isFullscreen().then((full) => {
      before = full;
      if (!full) return app.setFullscreen(true);
    });
    return () => {
      void entered.then(() => (before ? undefined : app.setFullscreen(false))).catch(() => {});
      editor?.focus();
    };
  }, [running, editor]);
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "F5" || e.ctrlKey || e.altKey || e.metaKey || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      e.stopPropagation();
      if (!running) present(e.shiftKey ? "current" : "start");
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active, running, present]);
  return (
    <Button variant="signal" icon={Play} title="From the first slide: F5. From this slide: Shift F5." onClick={() => present("current")}>
      Present
    </Button>
  );
}

function Find({ onClose }: { onClose: () => void }) {
  const editor = usePptxEditor();
  const revision = useEditorState((s) => s.revision);
  const [query, setQuery] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [at, setAt] = useState(-1);
  const options = { matchCase };
  const count = useMemo(() => (query ? (editor?.find.matches(query, { matchCase }).length ?? 0) : 0), [editor, query, matchCase, revision]);
  const look = (text: string, step: "next" | "previous", exact = matchCase) => {
    if (!text || !editor) return setAt(-1);
    editor.find[step](text, { matchCase: exact });
    setAt(editor.find.position(text, { matchCase: exact }) - 1);
  };
  return (
    <FindPanel
      query={query}
      onQuery={(text) => {
        setQuery(text);
        look(text, "next");
      }}
      at={at}
      count={count}
      matchCase={matchCase}
      onMatchCase={(on) => {
        setMatchCase(on);
        look(query, "next", on);
      }}
      onNext={() => look(query, "next")}
      onPrevious={() => look(query, "previous")}
      onReplace={(text) => {
        editor?.find.replace(query, text, options);
        if (editor) setAt(editor.find.position(query, options) - 1);
      }}
      onReplaceAll={(text) => {
        editor?.find.replaceAll(query, text, options);
        setAt(-1);
      }}
      onClose={() => {
        onClose();
        editor?.focus();
      }}
    />
  );
}

function Notes() {
  const { open } = useNotesPane();
  return open ? (
    <div className="pptx-editor shrink-0">
      <PptxEditor.NotesPane />
    </div>
  ) : null;
}

export function DeckScreen({ doc, active }: EditorProps) {
  const { bytes, error } = useOfficeBytes(doc, blankDeck);
  const [failure, setFailure] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [finding, setFinding] = useState(false);
  const [panel, setPanel] = useState(() => window.innerWidth >= 1200);
  const instance = useRef<Editor>(null);
  const root = useRef<HTMLDivElement>(null);
  const openExport = useCallback(() => setExporting(true), []);
  useOfficeKeys(doc, active, openExport);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (!(IS_MAC ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey || (key !== "f" && (key !== "h" || IS_MAC))) return;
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
        hint: "One page for every slide. Hidden slides are left out.",
        extension: "pdf",
        kind: "PDF",
        run: async (jobId, outPath) => pagesToPdf(jobId, doc.name, "slides", drawSlides(instance.current!), outPath),
      },
    ],
    [doc.name],
  );

  const problem = error ?? failure;
  if (problem !== null) return <Message icon={FileX} title="This presentation could not be opened" text={problem} error />;
  if (bytes === null) return null;
  return (
    <PptxEditor.Root document={bytes} mode="edit" colorMode="light" popups={POPUPS} onReady={(editor) => void (instance.current = editor)}>
      <Styles root={root} />
      <Wiring doc={doc} onFailure={setFailure} />
      <div ref={root} className="deck flex min-w-0 flex-1 flex-col gap-px bg-border-default">
        <OfficeBar doc={doc} onExport={openExport} primary={<Present active={active} />}>
          <ToolSep />
          <Button variant="ghost" icon={Search} onClick={() => setFinding(!finding)}>
            Find
          </Button>
          <DeckZoom />
          <DeckTable />
        </OfficeBar>
        <DeckTools panel={panel} onPanel={() => setPanel(!panel)} />
        <div className="flex min-h-0 flex-1 gap-px">
          <div className="pptx-editor flex w-55 shrink-0 bg-bg-base">
            <PptxEditor.SlideRail toggle={false} />
          </div>
          <div className="relative flex min-w-0 flex-1 flex-col gap-px bg-border-default">
            {finding && <Find onClose={() => setFinding(false)} />}
            <PptxEditor.Viewport className="flex min-h-0 flex-1">
              <PptxEditor.Content />
              <PptxEditor.HyperLink />
            </PptxEditor.Viewport>
            <Notes />
            <PptxEditor.EditNotice />
          </div>
          {panel && <DeckPanel />}
        </div>
        {/* Inside `root`, because its texts need `useDrawnStyles` too. It covers the whole window. */}
        <PptxEditor.Slideshow />
      </div>
      {exporting && <ExportWindow doc={doc} formats={formats} onClose={() => setExporting(false)} />}
    </PptxEditor.Root>
  );
}

/** Inside the editor, so it starts together with the first slide. */
function Styles({ root }: { root: React.RefObject<HTMLDivElement | null> }) {
  useDrawnStyles(root);
  return null;
}
