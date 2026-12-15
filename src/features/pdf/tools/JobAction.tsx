import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { X, type LucideIcon } from "lucide-react";
import { Button } from "../../../components/Button";
import { Icon } from "../../../components/Icon";
import { fileName } from "../../../lib/format";
import { useDocuments } from "../../../store/documents";
import { useJob, type Job, type JobTool } from "../../../store/job";
import { useUi } from "../../../store/ui";

async function openResult(path: string) {
  await useDocuments.getState().openPaths([path]);
  useUi.getState().setTool("pages");
}

function reveal(path: string) {
  revealItemInDir(path).catch(() => useUi.getState().showNotice(`${fileName(path)} is not there any more.`));
}

/** What the last operation made, or why it failed. */
function Outcome({ job }: { job: Job }) {
  const dismiss = useJob((s) => s.dismiss);
  const failed = job.status === "failed";
  const first = job.outputPaths[0];
  const count = job.outputPaths.length;
  return (
    <div
      role={failed ? "alert" : "status"}
      className={`flex flex-col gap-1.5 border p-2.5 ${
        failed ? "border-border-error bg-bg-error-subtle" : "border-border-success bg-bg-success-subtle"
      }`}
    >
      <div className="flex items-start gap-2">
        <p className="t-label-md min-w-0 flex-1 break-words text-text-primary">
          {failed ? job.error : count === 1 ? `Saved ${fileName(first!)}` : `Saved ${count} files`}
        </p>
        <button
          type="button"
          aria-label="Dismiss"
          onClick={dismiss}
          className="flex size-5 shrink-0 items-center justify-center text-icon-default hover:bg-bg-hover"
        >
          <Icon icon={X} size={12} />
        </button>
      </div>
      {first && (
        <div className="-mx-1.5 flex gap-1">
          {count === 1 && (
            <button type="button" onClick={() => void openResult(first)} className="t-label-md px-1.5 py-1 text-text-primary hover:bg-bg-hover">
              Open
            </button>
          )}
          <button type="button" onClick={() => reveal(first)} className="t-label-md px-1.5 py-1 text-text-primary hover:bg-bg-hover">
            Show in folder
          </button>
        </div>
      )}
    </div>
  );
}

/** The tool's one Signal button. It turns into progress and Cancel while the job runs. */
export function JobAction({
  docId,
  tools,
  icon,
  label,
  target,
  disabled,
  onRun,
}: {
  docId: string;
  tools: JobTool[];
  icon: LucideIcon;
  label: string;
  /** Where the result goes, e.g. "Q4 pack.pdf". */
  target: string;
  disabled: boolean;
  onRun: () => void;
}) {
  const job = useJob((s) => s.job);
  const cancel = useJob((s) => s.cancel);
  const mine = job && job.docId === docId && tools.includes(job.tool) ? job : null;
  const running = job?.status === "running";

  if (mine && running) {
    const percent = Math.round(mine.progress * 100);
    return (
      <>
        <div className="flex items-center">
          <span className="t-label-md flex-1 truncate text-text-secondary">{mine.label}</span>
          <span className="t-mono-sm text-text-primary">{percent}%</span>
        </div>
        <div role="progressbar" aria-label={mine.label} aria-valuenow={percent} className="h-1 bg-data-track">
          <div className="h-full bg-data-signal" style={{ width: `${percent}%` }} />
        </div>
        <Button variant="secondary" onClick={cancel}>
          Cancel
        </Button>
      </>
    );
  }
  return (
    <>
      {mine && mine.status !== "cancelled" && <Outcome job={mine} />}
      <Button variant="signal" icon={icon} disabled={disabled || running} onClick={onRun} className="w-full">
        {label}
      </Button>
      <p className="t-mono-caps truncate text-text-muted" title={target}>
        → {target}
      </p>
    </>
  );
}
