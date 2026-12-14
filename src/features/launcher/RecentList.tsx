import { FileText } from "lucide-react";
import { Icon } from "../../components/Icon";
import { formatAge, formatBytes } from "../../lib/format";
import type { RecentFile } from "../../types/settings";
import { WeeklyStats } from "./WeeklyStats";

/** Right column (Figma 127:850): recent files + weekly stats card. */
export function RecentList({ files }: { files: RecentFile[] }) {
  return (
    <aside className="flex w-80 shrink-0 flex-col gap-0.5 overflow-hidden bg-bg-base p-4">
      <div className="flex pb-2.5">
        <p className="t-mono-caps text-text-muted">RECENT · {files.length}</p>
        <span className="flex-1" />
        <button type="button" className="t-mono-caps text-text-muted hover:text-text-primary">
          CLEAR
        </button>
      </div>
      <ul className="flex min-h-0 flex-col gap-0.5 overflow-y-auto">
        {files.map((f) => (
          <li key={f.path}>
            <button
              type="button"
              title={f.path}
              className="flex w-full items-start gap-2.5 px-2 py-2.5 text-left transition-colors duration-150 hover:bg-bg-raised"
            >
              <Icon icon={FileText} className="shrink-0 text-icon-default" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.75">
                <span className="t-label-md truncate text-text-primary">{f.name}</span>
                <span className="t-mono-caps truncate text-text-muted">
                  {formatBytes(f.sizeBytes)} · {f.pageCount} PAGES · {formatAge(f.openedAt)}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <span className="flex-1" />
      <WeeklyStats />
    </aside>
  );
}
