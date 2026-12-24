import {
  ArrowRight,
  Check,
  ExternalLink,
  FileCheck,
  FolderCheck,
  FolderOpen,
  GitMerge,
  PenTool,
  Scissors,
  Shrink,
  X,
  type LucideIcon,
} from "lucide-react";
import { motion } from "framer-motion";
import { Button } from "../../../components/Button";
import { ChangeBadge } from "../../../components/ChangeBadge";
import { Icon } from "../../../components/Icon";
import { formatBytes } from "../../../lib/format";
import { doneTitle, savedAs } from "../../../lib/jobText";
import { folderOf } from "../../../lib/outputName";
import { openInTool, startTool } from "../../../shell/openFiles";
import { useJob, type Job, type JobTool } from "../../../store/job";
import { revealFile } from "../../../store/saveActions";
import type { Tool } from "../../../store/ui";
import { InspectorSection } from "../tools/Inspector";

/** Tools that can take the new file further. Others join this list in their own phase. */
const CHAIN: { tool: Tool; name: string; blurb: string; icon: LucideIcon }[] = [
  { tool: "merge", name: "Merge", blurb: "Join with other files", icon: GitMerge },
  { tool: "split", name: "Split", blurb: "Cut into smaller files", icon: Scissors },
  { tool: "compress", name: "Compress", blurb: "Make the file smaller", icon: Shrink },
  { tool: "sign", name: "Sign", blurb: "Place a saved signature", icon: PenTool },
];

const TEXT: Record<JobTool, { tool: Tool | null; back: string }> = {
  merge: { tool: "merge", back: "Back to the board" },
  organize: { tool: "merge", back: "Back to the board" },
  "extract-pages": { tool: "merge", back: "Back to the board" },
  split: { tool: "split", back: "Back to the parts" },
  compress: { tool: "compress", back: "Change settings" },
  sign: { tool: "sign", back: "Back to signing" },
  "extract-images": { tool: "extract-images", back: "Back to the images" },
  "pdf-to-images": { tool: "pdf-to-images", back: "Change settings" },
  "images-to-pdf": { tool: null, back: "Back to the images" },
  markdown: { tool: null, back: "Back to the document" },
  copy: { tool: null, back: "" },
  office: { tool: null, back: "" },
};

const duration = (ms: number) => (ms < 60_000 ? `${Math.max(0.1, ms / 1000).toFixed(1)} S` : `${Math.round(ms / 60_000)} MIN`);

/** One PDF can be opened here and passed on to another tool. Images and sets of files cannot. */
const isOnePdf = (job: Job) => job.outputPaths.length === 1 && /\.pdf$/i.test(job.outputPaths[0]!);

function Result({ job }: { job: Job }) {
  const { inputBytes, outputBytes, outputPaths } = job;
  const compressed = job.tool === "compress";
  const written = outputPaths.length === 1 ? "Written as a new file." : `In ${outputPaths.length} new files.`;
  return (
    <div className="flex flex-col gap-2.5 border border-border-success bg-bg-success-subtle p-4">
      <div className="flex items-center gap-2.5">
        <p className="t-mono-metric flex-1 text-text-primary">{formatBytes(outputBytes)}</p>
        {compressed && <ChangeBadge before={inputBytes} after={outputBytes} />}
      </div>
      <p className="t-body-sm text-text-secondary">
        {compressed ? `Down from ${formatBytes(inputBytes)}. ${formatBytes(inputBytes - outputBytes)} saved.` : written}
      </p>
      {compressed && (
        <div className="h-1.5 bg-data-track" role="presentation">
          <div className="h-full bg-data-positive" style={{ width: `${Math.max(1, (outputBytes / inputBytes) * 100)}%` }} />
        </div>
      )}
    </div>
  );
}

function SavedAs({ job }: { job: Job }) {
  const first = job.outputPaths[0]!;
  const count = job.outputPaths.length;
  const folder = folderOf(first);
  return (
    <InspectorSection label="SAVED AS">
      <div className="flex items-center gap-2.5 border border-border-default p-2.5">
        <Icon icon={count === 1 ? FileCheck : FolderCheck} size={18} className="shrink-0 text-icon-default" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="t-label-md truncate text-text-primary" title={first}>
            {savedAs(job.outputPaths)}
          </span>
          <span className="t-mono-caps truncate text-text-secondary" title={folder}>
            {folder}
          </span>
        </div>
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" icon={FolderOpen} onClick={() => revealFile(first)} className="flex-1">
          Reveal in folder
        </Button>
        {isOnePdf(job) && (
          <Button variant="secondary" icon={ExternalLink} onClick={() => void openInTool(first, "pages")}>
            Open
          </Button>
        )}
      </div>
      <p className="t-mono-caps text-text-secondary">{job.tool === "images-to-pdf" ? "IMAGES" : "ORIGINAL"} KEPT UNTOUCHED</p>
    </InspectorSection>
  );
}

function Chain({ job }: { job: Job }) {
  return (
    <InspectorSection label="CHAIN ANOTHER TOOL ON THIS FILE">
      {CHAIN.filter((c) => c.tool !== TEXT[job.tool].tool).map(({ tool, name, blurb, icon }) => (
        <button
          key={tool}
          type="button"
          onClick={() => void openInTool(job.outputPaths[0]!, tool)}
          className="flex items-center gap-2.5 border border-border-default p-2.5 text-left transition-colors duration-150 hover:bg-bg-hover"
        >
          <span className="flex size-7 shrink-0 items-center justify-center bg-bg-hover">
            <Icon icon={icon} className="text-icon-default" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="t-label-md text-text-primary">{name}</span>
            <span className="t-body-sm text-text-secondary">{blurb}</span>
          </span>
          <Icon icon={ArrowRight} size={14} className="text-icon-muted" />
        </button>
      ))}
    </InspectorSection>
  );
}

/** Result of any tool, in place of its inspector (Figma 135:2652). */
export function DonePanel({ job }: { job: Job }) {
  const dismiss = useJob((s) => s.dismiss);
  const text = TEXT[job.tool];
  const saved = job.outputPaths.length > 0;
  return (
    <aside className="flex w-80 shrink-0 flex-col overflow-hidden bg-bg-base" aria-label="Result">
      <motion.div
        initial={{ opacity: 0, x: 32 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.3, ease: "easeOut" }}
        className="flex min-h-0 flex-1 flex-col gap-4.5 overflow-y-auto p-4.5"
      >
        <header className="flex flex-col gap-1">
          <div className="flex items-center gap-2.5">
            {saved && (
              <span className="flex size-5.5 shrink-0 items-center justify-center bg-data-positive text-text-on-signal">
                <Icon icon={Check} size={14} />
              </span>
            )}
            <h2 className="t-display-sm m-0 flex-1 text-text-primary">
              {doneTitle(job)}
            </h2>
            <button
              type="button"
              aria-label="Close result"
              title="Close result"
              onClick={dismiss}
              className="flex size-6 shrink-0 items-center justify-center text-icon-default hover:bg-bg-hover"
            >
              <Icon icon={X} size={14} />
            </button>
          </div>
          <p className="t-mono-caps text-text-secondary">DONE IN {duration(job.durationMs)} · ON THIS MACHINE</p>
        </header>
        {saved ? (
          <>
            <Result job={job} />
            <SavedAs job={job} />
            {isOnePdf(job) && <Chain job={job} />}
          </>
        ) : (
          <div className="flex flex-col gap-2.5 border border-border-default bg-bg-raised p-4">
            <p className="t-mono-metric text-text-primary">{formatBytes(job.inputBytes)}</p>
            <p className="t-body-sm text-text-secondary">
              A compressed copy would not be smaller than your file, so nothing was saved. Keep using the original.
            </p>
          </div>
        )}
      </motion.div>
      <div className="flex shrink-0 flex-col gap-2 px-4.5 pt-2 pb-4.5">
        {job.tool === "compress" && saved ? (
          <Button variant="secondary" onClick={() => void startTool("compress")} className="w-full">
            Compress another file
          </Button>
        ) : (
          <Button variant="secondary" onClick={dismiss} className="w-full">
            {text.back}
          </Button>
        )}
      </div>
    </aside>
  );
}
