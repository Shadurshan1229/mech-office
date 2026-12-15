import { Fragment } from "react";
import { ArrowRight, Plus, Scissors, Trash2 } from "lucide-react";
import { Button } from "../../../../components/Button";
import { Checkbox } from "../../../../components/Checkbox";
import { DraftInput, Field } from "../../../../components/Field";
import { Icon } from "../../../../components/Icon";
import { Segmented } from "../../../../components/Segmented";
import { pagesLabel } from "../../../../lib/format";
import { partName } from "../../../../lib/outputName";
import { formatRanges, leftOut, nextRange, parseRanges, toggleCut, type Range } from "../../../../lib/splitRanges";
import { useBoards, type SplitMode, type SplitPlan } from "../../../../store/boards";
import { useDocuments, type OpenDocument } from "../../../../store/documents";
import { partsFolder, saveSplit, splitParts } from "../../../../store/saveActions";
import { DonePanel } from "../../done/DonePanel";
import { PaperThumb } from "../../workspace/PaperThumb";
import { InspectorSection, ToolInspector } from "../Inspector";
import { JobAction, useDoneJob } from "../JobAction";

const NO_THUMBS: string[] = [];
const MODES: { value: SplitMode; label: string }[] = [
  { value: "ranges", label: "Ranges" },
  { value: "every", label: "Every N" },
  { value: "each", label: "Each page" },
];
const pageSpan = (r: Range) => (r.start === r.end ? `PAGE ${r.start}` : `PAGES ${r.start}-${r.end}`);
const numberOfPages = (r: Range) => r.end - r.start + 1;

/** One output file: its name and its pages. Clicking between two pages cuts there. */
function PartCard({
  doc,
  range,
  index,
  active,
  fileName,
  onActivate,
  onCut,
}: {
  doc: OpenDocument;
  range: Range;
  index: number;
  active: boolean;
  fileName: string;
  onActivate: () => void;
  onCut: (page: number) => void;
}) {
  const thumbs = useDocuments((s) => s.thumbs[doc.docId]) ?? NO_THUMBS;
  const pages = Array.from({ length: numberOfPages(range) }, (_, i) => range.start + i);
  return (
    <section
      aria-label={`Part ${index + 1}`}
      onPointerDown={onActivate}
      // Long documents can have hundreds of parts; the browser skips the ones out of view.
      style={{ contentVisibility: "auto", containIntrinsicSize: "auto 220px" }}
      className={`flex shrink-0 flex-col gap-2.5 border bg-bg-base p-3 ${active ? "border-border-signal" : "border-border-default"}`}
    >
      <header className="flex items-center gap-2.5">
        <span
          className={`t-mono-caps flex h-5.5 min-w-5.5 shrink-0 items-center justify-center px-1 ${
            active ? "bg-bg-signal text-text-on-signal" : "bg-bg-inverse text-text-inverse"
          }`}
        >
          {index + 1}
        </span>
        <h3 className="t-label-lg m-0 shrink-0 text-text-primary">Part {index + 1}</h3>
        <span className="t-mono-caps shrink-0 text-text-secondary">
          {pageSpan(range)} · {pagesLabel(numberOfPages(range))}
        </span>
        <span className="flex-1" />
        <Icon icon={ArrowRight} size={14} className="shrink-0 text-icon-muted" />
        <span className="t-mono-sm min-w-0 truncate text-text-secondary" title={fileName}>
          {fileName}
        </span>
      </header>
      <div className="flex flex-wrap gap-y-2.5">
        {pages.map((page) => (
          <div key={page} className="flex">
            <div className="flex w-27.5 flex-col items-center gap-1.5 p-1.5">
              <PaperThumb src={thumbs[page - 1]} size={doc.pageSizes[page - 1]!} />
              <span className="t-mono-caps text-text-secondary">{String(page).padStart(2, "0")}</span>
            </div>
            {page < range.end && (
              <button
                type="button"
                aria-label={`Cut after page ${page}`}
                title={`Cut after page ${page}`}
                onClick={() => onCut(page)}
                className="group -mx-1 flex w-4.5 items-center justify-center"
              >
                <span className="h-full w-0 border border-dashed border-transparent group-hover:border-border-signal group-focus-visible:border-border-signal" />
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

/** Marker between two parts. Clicking it joins them again. */
function CutRow({ page, onJoin }: { page: number; onJoin: () => void }) {
  return (
    <button type="button" title="Remove this cut" onClick={onJoin} className="flex shrink-0 items-center gap-2.5 pl-1 hover:bg-bg-hover">
      <Icon icon={Scissors} size={14} className="text-text-signal" />
      <span aria-hidden className="h-0 flex-1 border border-dashed border-border-signal" />
      <span className="t-mono-caps text-text-signal">CUT AFTER PAGE {page}</span>
    </button>
  );
}

function SplitBoard({ doc, split, parts }: { doc: OpenDocument; split: SplitPlan; parts: Range[] }) {
  const { patchSplit } = useBoards.getState();
  const missing = leftOut(parts, doc.pageCount);
  // A cut made while in "every N" or "each page" continues from those parts as ranges.
  const cut = (page: number) => patchSplit(doc.docId, { mode: "ranges", ranges: toggleCut(parts, page) });
  return (
    <section className="flex min-w-0 flex-1 flex-col gap-3 bg-bg-raised pt-3" aria-label="Parts">
      <p className="t-mono-caps shrink-0 truncate px-6 text-text-secondary">
        {pagesLabel(doc.pageCount)} → {parts.length} {parts.length === 1 ? "FILE" : "FILES"} · CLICK BETWEEN PAGES TO CUT
      </p>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-6 pb-6">
        {parts.map((range, i) => {
          const next = parts[i + 1];
          return (
            <Fragment key={i}>
              <PartCard
                doc={doc}
                range={range}
                index={i}
                active={i === split.active}
                fileName={partName(split.template, doc.name, i + 1)}
                onActivate={() => patchSplit(doc.docId, { active: i })}
                onCut={cut}
              />
              {next?.start === range.end + 1 && <CutRow page={range.end} onJoin={() => cut(range.end)} />}
            </Fragment>
          );
        })}
        {missing.length > 0 && (
          <p className="t-body-sm shrink-0 text-text-secondary">
            Not in any file: {formatRanges(missing)}. These pages stay in the original only.
          </p>
        )}
      </div>
    </section>
  );
}

function RangeRows({ doc, split }: { doc: OpenDocument; split: SplitPlan }) {
  const { patchSplit } = useBoards.getState();
  const { ranges } = split;
  const setRange = (index: number, change: Partial<Range>) => {
    const range = { ...ranges[index]!, ...change };
    const inside = (n: number) => Number.isInteger(n) && n >= 1 && n <= doc.pageCount;
    if (!inside(range.start) || !inside(range.end) || range.start > range.end) return "Not a valid range.";
    patchSplit(doc.docId, { ranges: ranges.map((r, i) => (i === index ? range : r)), active: index });
  };
  return (
    <InspectorSection label={`RANGES · ${ranges.length}`}>
      {ranges.map((range, i) => (
        <div key={i} className="flex items-center gap-2">
          <DraftInput
            numeric
            label={`First page of part ${i + 1}`}
            value={String(range.start)}
            commit={(text) => setRange(i, { start: Number(text) })}
          />
          <span className="t-mono-caps text-text-secondary">TO</span>
          <DraftInput
            numeric
            label={`Last page of part ${i + 1}`}
            value={String(range.end)}
            commit={(text) => setRange(i, { end: Number(text) })}
          />
          <button
            type="button"
            aria-label={`Remove part ${i + 1}`}
            disabled={ranges.length === 1}
            onClick={() => patchSplit(doc.docId, { ranges: ranges.filter((_, j) => j !== i), active: 0 })}
            className="flex size-7 shrink-0 items-center justify-center text-icon-default hover:bg-bg-hover disabled:text-icon-muted disabled:hover:bg-transparent"
          >
            <Icon icon={Trash2} size={14} />
          </button>
        </div>
      ))}
      <Button
        variant="secondary"
        icon={Plus}
        className="w-full"
        onClick={() => patchSplit(doc.docId, { ranges: [...ranges, nextRange(ranges, doc.pageCount)], active: ranges.length })}
      >
        Add range
      </Button>
      <Field
        label="Or type ranges"
        value={formatRanges(ranges)}
        commit={(text) => {
          const parsed = parseRanges(text, doc.pageCount);
          if (typeof parsed === "string") return parsed;
          patchSplit(doc.docId, { ranges: parsed, active: 0 });
        }}
      />
    </InspectorSection>
  );
}

function SplitInspector({ doc, split, parts }: { doc: OpenDocument; split: SplitPlan; parts: Range[] }) {
  const { patchSplit } = useBoards.getState();
  const patch = (change: Partial<SplitPlan>) => patchSplit(doc.docId, change);
  return (
      <ToolInspector
        title="Split"
        hint="ONE FILE IN, MANY OUT"
        footer={
          <JobAction
            docId={doc.docId}
            tools={["split"]}
            icon={Scissors}
            label={`Split into ${parts.length} ${parts.length === 1 ? "file" : "files"}`}
            target={split.newFolder ? `${partsFolder(doc.name)}/` : partName(split.template, doc.name, 1)}
            disabled={parts.length === 1 && numberOfPages(parts[0]!) === doc.pageCount}
            onRun={() => void saveSplit(doc.docId)}
          />
        }
      >
        <InspectorSection label="MODE">
          <Segmented label="Split mode" value={split.mode} options={MODES} onChange={(mode) => patch({ mode, active: 0 })} />
        </InspectorSection>
        {split.mode === "ranges" && <RangeRows doc={doc} split={split} />}
        {split.mode === "every" && (
          <Field
            label="Pages per file"
            value={String(split.every)}
            commit={(text) => {
              const n = Number(text);
              if (!Number.isInteger(n) || n < 1 || n > doc.pageCount) return `Type a number from 1 to ${doc.pageCount}.`;
              patch({ every: n, active: 0 });
            }}
          />
        )}
        <InspectorSection label="OUTPUT">
          <Field
            label="File names"
            value={split.template}
            commit={(text) => {
              if (!text.includes("{n}")) return "Keep {n} in the name. It becomes the part number.";
              patch({ template: text.trim() });
            }}
          />
          <Checkbox label="Put parts in a new folder" checked={split.newFolder} onChange={(newFolder) => patch({ newFolder })} />
          <Checkbox
            label="Keep bookmarks inside each part"
            checked={split.keepBookmarks}
            onChange={(keepBookmarks) => patch({ keepBookmarks })}
          />
        </InspectorSection>
      </ToolInspector>
  );
}

/** Split (Figma 136:2757): part cards with cut markers, and the inspector. */
export function SplitTool({ doc }: { doc: OpenDocument }) {
  const split = useBoards((s) => s.splits[doc.docId]);
  const done = useDoneJob(doc.docId, ["split"]);
  if (!split) return null;
  const parts = splitParts(split, doc.pageCount);
  return (
    <>
      <SplitBoard key={doc.docId} doc={doc} split={split} parts={parts} />
      {done ? (
        <DonePanel job={done} />
      ) : (
        <SplitInspector key={`inspector-${doc.docId}`} doc={doc} split={split} parts={parts} />
      )}
    </>
  );
}
