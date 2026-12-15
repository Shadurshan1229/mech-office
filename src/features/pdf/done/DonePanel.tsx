import {
  ArrowRight,
  Check,
  ExternalLink,
  FileCheck,
  FolderCheck,
  FolderOpen,
  GitMerge,
  Scissors,
  Shrink,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "../../../components/Button";
import { ChangeBadge } from "../../../components/ChangeBadge";
import { Icon } from "../../../components/Icon";
import { fileName, formatBytes } from "../../../lib/format";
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
];

const TEXT: Record<JobTool, { title: string; tool: Tool | null; back: string }> = {
  merge: { title: "Merged", tool: "merge", back: "Back to the board" },
  organize: { title: "Saved", tool: "merge", back: "Back to the board" },
  "extract-pages": { title: "Extracted", tool: "merge", back: "Back to the board" },
  split: { title: "Split", tool: "split", back: "Back to the parts" },
  compress: { title: "Compressed", tool: "compress", back: "Change settings" },
  "extract-images": { title: "Exported", tool: "extract-images", back: "Back to the images" },
  "pdf-to-images": { title: "Saved as images", tool: "pdf-to-images", back: "Change settings" },
  "images-to-pdf": { title: "PDF ready", tool: null, back: "Back to the images" },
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
            {count === 1 ? fileName(first) : `${count} files in ${fileName(folder)}`}
          </span>
          <span className="t-mono-caps truncate text-text-muted" title={folder}>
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
      <p className="t-mono-caps text-text-muted">{job.tool === "images-to-pdf" ? "IMAGES" : "ORIGINAL"} KEPT UNTOUCHED</p>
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
    <aside className="flex w-80 shrink-0 flex-col bg-bg-base" aria-label="Result">
      <div className="flex min-h-0 flex-1 flex-col gap-4.5 overflow-y-auto p-4.5">
        <header className="flex flex-col gap-1">
          <div className="flex items-center gap-2.5">
            {saved && (
              <span className="flex size-5.5 shrink-0 items-center justify-center bg-data-positive text-text-on-signal">
                <Icon icon={Check} size={14} />
              </span>
            )}
            <h2 role="status" className="t-display-sm m-0 flex-1 text-text-primary">
              {saved ? text.title : "Already small"}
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
          <p className="t-mono-caps text-text-muted">DONE IN {duration(job.durationMs)} · ON THIS MACHINE</p>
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
      </div>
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
