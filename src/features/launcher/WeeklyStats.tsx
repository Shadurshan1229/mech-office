import { formatBytes } from "../../lib/format";
import { useStats } from "../../store/stats";
import { thisWeek } from "../../types/stats";

/** "Saved by compress · this week" card (Figma 127:904). The bar is the share of those files that went away. */
export function WeeklyStats() {
  const { savedBytes, compressedBytes, filesProcessed } = thisWeek(useStats((s) => s.week));
  const saved = compressedBytes > 0 ? savedBytes / compressedBytes : 0;
  return (
    <section className="flex flex-col gap-1.5 border border-border-default p-3.5">
      <p className="t-mono-caps text-text-secondary">SAVED BY COMPRESS · THIS WEEK</p>
      <p className="t-mono-metric text-text-primary">{formatBytes(savedBytes)}</p>
      <div className="h-1 w-full bg-data-track" role="presentation">
        <div className="h-1 bg-data-signal" style={{ width: `${Math.round(saved * 100)}%` }} />
      </div>
      <p className="t-mono-caps text-text-secondary">
        {filesProcessed} {filesProcessed === 1 ? "FILE" : "FILES"} PROCESSED · 0 UPLOADED
      </p>
    </section>
  );
}
