import { useEffect } from "react";
import { FileText, X } from "lucide-react";
import { Icon } from "../../components/Icon";
import { formatAge, formatBytes, pagesLabel } from "../../lib/format";
import { useDocuments } from "../../store/documents";
import { useRecent } from "../../store/recent";
import { WeeklyStats } from "./WeeklyStats";

/** Right column (Figma 127:850): recent files + weekly stats card. */
export function RecentList() {
  const files = useRecent((s) => s.files);
  const missing = useRecent((s) => s.missing);
  const { checkMissing, remove, clear } = useRecent.getState();
  const openPaths = useDocuments((s) => s.openPaths);

  useEffect(() => void checkMissing(), [checkMissing]);

  return (
    <aside className="flex w-80 shrink-0 flex-col gap-0.5 overflow-hidden bg-bg-base p-4">
      <div className="flex shrink-0 pb-2.5">
        <p className="t-mono-caps text-text-secondary">RECENT · {files.length}</p>
        <span className="flex-1" />
        {files.length > 0 && (
          <button type="button" onClick={() => void clear()} className="t-mono-caps text-text-secondary hover:text-text-primary">
            CLEAR
          </button>
        )}
      </div>
      {files.length === 0 && <p className="t-body-sm text-text-secondary">PDFs you open will show up here.</p>}
      <ul className="m-0 flex min-h-0 list-none flex-col gap-0.5 overflow-y-auto p-0">
        {files.map((f) => {
          const gone = missing.has(f.path);
          return (
            <li key={f.path} className="flex shrink-0 items-start transition-colors duration-150 hover:bg-bg-raised">
              <button
                type="button"
                title={f.path}
                onClick={() => void openPaths([f.path])}
                className="flex min-w-0 flex-1 items-start gap-2.5 px-2 py-2.5 text-left"
              >
                <Icon icon={FileText} className={`shrink-0 ${gone ? "text-icon-muted" : "text-icon-default"}`} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.75">
                  <span className={`t-label-md truncate ${gone ? "text-text-muted" : "text-text-primary"}`}>{f.name}</span>
                  <span className="t-mono-caps truncate text-text-secondary">
                    {gone ? "MISSING" : `${formatBytes(f.sizeBytes)} · ${pagesLabel(f.pageCount)} · ${formatAge(f.openedAt)}`}
                  </span>
                </span>
              </button>
              {gone && (
                <button
                  type="button"
                  aria-label={`Remove ${f.name} from recent files`}
                  title="Remove from this list"
                  onClick={() => void remove(f.path)}
                  className="m-2 flex size-5 shrink-0 items-center justify-center text-icon-default hover:bg-bg-hover"
                >
                  <Icon icon={X} size={12} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <span className="flex-1" />
      <WeeklyStats />
    </aside>
  );
}
