import { X, type LucideIcon } from "lucide-react";
import { Button } from "../../../components/Button";
import { Icon } from "../../../components/Icon";
import { useJob, type Job, type JobTool } from "../../../store/job";

function Failure({ message }: { message: string }) {
  const dismiss = useJob((s) => s.dismiss);
  return (
    <div role="alert" className="flex items-start gap-2 border border-border-error bg-bg-error-subtle p-2.5">
      <p className="t-label-md min-w-0 flex-1 break-words text-text-primary">{message}</p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={dismiss}
        className="flex size-5 shrink-0 items-center justify-center text-icon-default hover:bg-bg-hover"
      >
        <Icon icon={X} size={12} />
      </button>
    </div>
  );
}

/** This tab's finished job, if one of these tools made it. Its result replaces the inspector. */
export function useDoneJob(docId: string, tools: JobTool[]): Job | null {
  const job = useJob((s) => s.job);
  return job?.docId === docId && job.status === "done" && tools.includes(job.tool) ? job : null;
}

/** The tool's one Signal button. It turns into progress and Cancel while the job runs. */
export function JobAction({
  docId,
  tools,
  icon,
  label,
  target,
  note,
  disabled,
  onRun,
}: {
  docId: string;
  tools: JobTool[];
  icon: LucideIcon;
  label: string;
  /** Where the result goes, e.g. "Q4 pack.pdf". */
  target?: string;
  /** Shown instead, when the folder is already on screen. */
  note?: string;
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
      {mine?.status === "failed" && mine.error && <Failure message={mine.error} />}
      <Button variant="signal" icon={icon} disabled={disabled || running} onClick={onRun} className="w-full">
        {label}
      </Button>
      <p className="t-mono-caps truncate text-text-secondary" title={target ?? note}>
        {target === undefined ? note : `→ ${target}`}
      </p>
    </>
  );
}
