import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, FileX, X } from "lucide-react";
import { Checkbox } from "../../components/Checkbox";
import { Segmented } from "../../components/Segmented";
import { gridToCsv, gridToPdf } from "../../lib/grid";
import { lostText, shownNumber } from "../../lib/gridMath";
import { IS_MAC } from "../../shell/platform";
import { registerEditor, useOffice, type OfficeDoc } from "../../store/office";
import { ExportWindow, type ExportFormat } from "../office/ExportWindow";
import { OfficeBar, ToolButton, useOfficeKeys } from "../office/OfficeBar";
import type { EditorProps } from "../office/OfficeLayer";
import { Message } from "../preview/Message";
import { FormulaBar } from "./FormulaBar";
import { GridTools } from "./GridTools";
import { createGrid, GridContext, useGrid, useGridState } from "./gridStore";
import { Sheet } from "./Sheet";
import { SheetTabs } from "./SheetTabs";
import "./grid.css";

function Find({ onClose }: { onClose: () => void }) {
  const grid = useGrid();
  const [text, setText] = useState("");
  const [missing, setMissing] = useState(false);
  const go = async (back: boolean) => text !== "" && setMissing(!(await grid.find(text, back)));
  return (
    <div
      role="search"
      className="absolute top-9 right-5 z-20 flex items-center gap-1 border border-border-strong bg-bg-base p-2"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
    >
      <input
        autoFocus
        aria-label="Find"
        placeholder="Find in this workbook"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setMissing(false);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          void go(e.shiftKey);
        }}
        className="t-body-sm h-8 w-56 border border-border-default bg-bg-base px-2.5 text-text-primary placeholder:text-text-muted focus:border-border-signal"
      />
      {missing && <span className="t-mono-sm px-1 text-text-secondary">NOT FOUND</span>}
      <ToolButton label="Previous" icon={ChevronUp} disabled={!text} onClick={() => void go(true)} />
      <ToolButton label="Next" icon={ChevronDown} disabled={!text} onClick={() => void go(false)} />
      <ToolButton label="Close" icon={X} onClick={onClose} />
    </div>
  );
}

function LostBar() {
  const text = useGridState((s) => lostText(s.lost));
  const [closed, setClosed] = useState(false);
  if (!text || closed) return null;
  return (
    <div role="status" className="flex shrink-0 items-center gap-2 bg-bg-warning-subtle py-0.5 pr-1.5 pl-4">
      <p className="t-body-sm m-0 min-w-0 flex-1 text-text-primary">{text}</p>
      <ToolButton label="Close this message" icon={X} onClick={() => setClosed(true)} />
    </div>
  );
}

/** SUM, AVG and COUNT of the selection in the status bar. */
function Facts({ id }: { id: string }) {
  const picked = useGridState((s) => s.picked);
  const rows = useGridState((s) => s.info?.rows ?? 0);
  const busy = useGridState((s) => s.busy);
  useEffect(() => {
    const parts: string[] = [];
    if (picked && picked.count > 1) {
      if (picked.numbers > 0) parts.push(`SUM ${shownNumber(picked.sum)}`, `AVG ${shownNumber(picked.sum / picked.numbers)}`);
      parts.push(`COUNT ${picked.count.toLocaleString("en-US")}`);
    }
    useOffice.getState().setFacts(id, busy ? "WORKING" : parts.join("   ·   "), `${rows.toLocaleString("en-US")} ${rows === 1 ? "ROW" : "ROWS"}`);
  }, [id, picked, rows, busy]);
  return null;
}

function Export({ doc, onClose }: { doc: OfficeDoc; onClose: () => void }) {
  const grid = useGrid();
  const { sheet, sheets, columns } = useGridState((s) => s.info)!;
  const [all, setAll] = useState(false);
  const [landscape, setLandscape] = useState(columns > 7);
  const [letter, setLetter] = useState(false);
  const [fit, setFit] = useState(true);
  const [lines, setLines] = useState(true);
  const many = sheets.filter((s) => !s.hidden).length > 1;
  const name = sheets[sheet]!.name;
  const { book } = grid.getState();
  const formats: ExportFormat[] = [
    {
      id: "pdf",
      label: "PDF",
      hint: "The cells as pages. Rows that are frozen come again at the top of every page.",
      extension: "pdf",
      kind: "PDF",
      run: async (jobId, outPath) => {
        await grid.settled();
        return gridToPdf(jobId, book, doc.name.replace(/\.[^.]+$/, ""), { sheet: all ? null : sheet, landscape, letter, fit, lines }, outPath);
      },
      options: (
        <div className="flex flex-col gap-3.5">
          {many && (
            <Segmented
              label="Sheets"
              value={all ? "all" : "one"}
              options={[{ value: "one", label: "This sheet" }, { value: "all", label: "All sheets" }]}
              onChange={(v) => setAll(v === "all")}
            />
          )}
          <Segmented
            label="Direction"
            value={landscape ? "landscape" : "portrait"}
            options={[{ value: "portrait", label: "Portrait" }, { value: "landscape", label: "Landscape" }]}
            onChange={(v) => setLandscape(v === "landscape")}
          />
          <Segmented label="Paper" value={letter ? "letter" : "a4"} options={[{ value: "a4", label: "A4" }, { value: "letter", label: "Letter" }]} onChange={(v) => setLetter(v === "letter")} />
          <Checkbox label="Make the columns fit the page" checked={fit} onChange={setFit} />
          <Checkbox label="Lines between the cells" checked={lines} onChange={setLines} />
        </div>
      ),
    },
    {
      id: "csv",
      label: "CSV",
      hint: `The sheet ${name} as plain text, with its values as they are shown.`,
      extension: "csv",
      kind: "CSV",
      run: async (jobId, outPath) => {
        await grid.settled();
        return gridToCsv(jobId, book, sheet, outPath);
      },
    },
  ];
  return <ExportWindow doc={doc} formats={formats} onClose={onClose} />;
}

export function GridScreen({ doc, active }: EditorProps) {
  // One workbook for as long as the tab is open.
  const first = useRef(doc);
  const grid = useMemo(() => createGrid(first.current), []);
  const [exporting, setExporting] = useState(false);
  const [finding, setFinding] = useState(false);
  const [state, setState] = useState<{ ready: boolean; error: string | null }>({ ready: false, error: null });

  useEffect(() => grid.subscribe((s) => setState((old) => (old.ready === (s.info !== null) && old.error === s.error ? old : { ready: s.info !== null, error: s.error }))), [grid]);
  useEffect(() => {
    void grid.open();
    return () => grid.close();
  }, [grid]);
  useEffect(() => {
    if (!state.ready) return;
    return registerEditor(doc.id, { save: grid.save, draft: grid.keepDraft });
  }, [grid, doc.id, state.ready]);

  // Before the keys of the office bar: Ctrl S must save what is being typed as well.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(IS_MAC ? e.metaKey : e.ctrlKey) || e.altKey) return;
      const code = e.key.toLowerCase();
      if (["s", "e", "n", "w", "p"].includes(code)) grid.enter();
      if (code !== "f" || e.shiftKey || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      e.stopPropagation();
      grid.enter();
      setFinding(true);
    };
    // A click outside the cells ends typing, before the click does its work.
    const onPointer = (e: PointerEvent) => {
      if (grid.getState().draft && !(e.target as Element).closest?.("[data-typing]")) grid.enter();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointer, true);
    };
  }, [active, grid]);
  const openExport = useCallback(() => grid.getState().info && setExporting(true), [grid]);
  useOfficeKeys(doc, active, openExport);

  if (state.error) return <Message icon={FileX} title="This workbook cannot be opened" text={state.error} error />;
  return (
    <GridContext value={grid}>
      <div className="flex min-w-0 flex-1 flex-col gap-px bg-border-default">
        <OfficeBar doc={doc} onExport={openExport} />
        {state.ready && (
          <>
            <GridTools onFind={() => setFinding(true)} />
            <LostBar />
            <FormulaBar />
            <div className="relative flex min-h-0 flex-1">
              <Sheet active={active} />
              {finding && (
                <Find
                  onClose={() => {
                    setFinding(false);
                    grid.focusCells();
                  }}
                />
              )}
            </div>
            <SheetTabs />
            <Facts id={doc.id} />
          </>
        )}
        {!state.ready && <div className="flex-1 bg-bg-base" />}
      </div>
      {exporting && (
        <Export
          doc={doc}
          onClose={() => {
            setExporting(false);
            grid.focusCells();
          }}
        />
      )}
    </GridContext>
  );
}
