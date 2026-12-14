import { formatBytes } from "../../lib/format";
import { MOCK_WEEK } from "./mock";

/** "Saved by compress · this week" card (Figma 127:904). Mock data until Phase 4. */
export function WeeklyStats() {
  const w = MOCK_WEEK;
  return (
    <section className="flex flex-col gap-1.5 border border-border-default p-3.5">
      <p className="t-mono-caps text-text-muted">SAVED BY COMPRESS · THIS WEEK</p>
      <p className="t-mono-metric text-text-primary">{formatBytes(w.savedBytes)}</p>
      <div className="h-1 w-full bg-data-track" role="presentation">
        <div className="h-1 bg-data-signal" style={{ width: `${Math.round(w.barFraction * 100)}%` }} />
      </div>
      <p className="t-mono-caps text-text-muted">
        {w.filesProcessed} FILES PROCESSED · {w.uploaded} UPLOADED
      </p>
    </section>
  );
}
