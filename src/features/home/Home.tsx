import { Icon } from "../../components/Icon";
import { UpdateCard } from "../../shell/UpdatePanel";
import { APPS, type SuiteApp } from "../launcher/apps";
import { DropZone } from "../launcher/DropZone";
import { RecentList } from "../launcher/RecentList";
import { ToolTile } from "../launcher/ToolGrid";
import { TOOL_GROUPS, type ToolId } from "../launcher/tools";

const QUICK: ToolId[] = ["merge", "compress", "sign", "images-to-pdf"];
const quickTools = QUICK.flatMap((id) => TOOL_GROUPS.flatMap((g) => g.tools).find((t) => t.id === id) ?? []);

function AppTile({ app }: { app: SuiteApp }) {
  return (
    <button
      type="button"
      disabled={!app.open}
      title={app.open ? undefined : "Not available yet"}
      onClick={app.open}
      className="flex min-w-0 items-center gap-3.5 border border-border-default bg-bg-base p-4 text-left transition-colors duration-150 enabled:hover:bg-bg-hover disabled:opacity-60"
    >
      <span className={`flex size-11 shrink-0 items-center justify-center ${app.open ? "bg-bg-signal-subtle" : "bg-bg-hover"}`}>
        <Icon icon={app.icon} size={20} className={app.open ? "text-icon-active" : "text-icon-default"} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-center gap-2">
          <span className="t-label-lg flex-1 text-text-primary">{app.name}</span>
          <span className="t-mono-caps text-text-secondary">{app.tag}</span>
        </span>
        <span className="t-body-sm text-text-secondary">{app.blurb}</span>
      </span>
    </button>
  );
}

/** Start screen of the suite. Not in Figma: built from the parts of the PDF launcher. */
export function Home() {
  return (
    <div className="flex min-h-0 flex-1 gap-px bg-border-default">
      <div className="flex min-w-0 flex-1 flex-col gap-6 overflow-y-auto bg-bg-raised px-10 pt-7 pb-8">
        <header className="flex flex-col gap-1.5">
          <p className="t-mono-caps m-0 text-text-signal">MECH OFFICE</p>
          <h1 className="t-display-lg m-0 text-text-primary">What are you working on?</h1>
        </header>
        <UpdateCard />
        <DropZone />
        <section className="flex flex-col gap-2.5">
          <h2 className="t-mono-caps m-0 text-text-secondary">APPS</h2>
          <div className="grid grid-cols-3 gap-3">
            {APPS.map((app) => (
              <AppTile key={app.name} app={app} />
            ))}
          </div>
        </section>
        <section className="flex flex-col gap-2.5">
          <h2 className="t-mono-caps m-0 text-text-secondary">QUICK START</h2>
          <div className="grid grid-cols-4 items-stretch gap-3">
            {quickTools.map((tool) => (
              <ToolTile key={tool.id} tool={tool} />
            ))}
          </div>
        </section>
      </div>
      <RecentList />
    </div>
  );
}
