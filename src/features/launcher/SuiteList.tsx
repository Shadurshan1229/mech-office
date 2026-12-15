import { FileSpreadsheet, FileText, Monitor, NotebookPen, Type, type LucideIcon } from "lucide-react";
import { Icon } from "../../components/Icon";
import { PDFIUM_VERSION } from "../../lib/about";
import { MOD_LABEL } from "../../shell/platform";
import { useSettings } from "../../store/settings";

type SuiteApp = { name: string; icon: LucideIcon; tag: string; active?: boolean };

const APPS: SuiteApp[] = [
  { name: "PDF", icon: FileText, tag: `${MOD_LABEL} 1`, active: true },
  { name: "Notes", icon: NotebookPen, tag: "NEXT" },
  { name: "Write", icon: Type, tag: "SOON" },
  { name: "Grid", icon: FileSpreadsheet, tag: "SOON" },
  { name: "Deck", icon: Monitor, tag: "SOON" },
];

/** Left column (Figma 127:631): suite apps + engine / network card. Notes, Write, Grid, Deck are entries only. */
export function SuiteList() {
  const updates = useSettings((s) => s.settings.checkForUpdates);
  return (
    <aside className="flex w-55 shrink-0 flex-col gap-1 overflow-hidden bg-bg-base px-3 py-4">
      <p className="t-mono-caps pb-2 text-text-secondary">SUITE</p>
      {APPS.map((app) => (
        <div
          key={app.name}
          aria-current={app.active ? "page" : undefined}
          className={`flex items-center gap-2.5 border px-2.5 py-2 ${
            app.active ? "border-border-default bg-bg-raised" : "border-transparent"
          }`}
        >
          <Icon icon={app.icon} className={app.active ? "text-icon-active" : "text-icon-default"} />
          <span className={`t-label-md ${app.active ? "text-text-primary" : "text-text-secondary"}`}>{app.name}</span>
          <span className="flex-1" />
          <span className="t-mono-caps text-text-secondary">{app.tag}</span>
        </div>
      ))}
      <span className="flex-1" />
      <div className="flex flex-col gap-1.5 border border-border-default px-2.5 py-3">
        <p className="t-mono-caps text-text-secondary">ENGINE</p>
        <p className="t-mono-sm text-text-secondary">PDFium {PDFIUM_VERSION}</p>
        <p className="t-mono-caps text-text-secondary">NETWORK</p>
        <p className="flex items-center gap-1.5">
          <span className="size-1.5 bg-data-positive" />
          <span className="t-mono-sm text-text-secondary">{updates ? "Update check only" : "Off"}</span>
        </p>
      </div>
    </aside>
  );
}
