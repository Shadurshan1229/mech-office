import { House } from "lucide-react";
import { Badge } from "../../components/Badge";
import { Icon } from "../../components/Icon";
import { STAGE } from "../../lib/about";
import { useAppVersion } from "../../lib/appInfo";
import { MOD_LABEL } from "../../shell/platform";
import { useUi } from "../../store/ui";
import { useUpdates } from "../../store/updates";
import { APPS } from "./apps";

/** Version card at the foot of the list. Says so when a newer version is out. */
function VersionCard() {
  const version = useAppVersion();
  const { status, version: newer, setOpen } = useUpdates();
  return (
    <div className="flex flex-col items-start gap-2 border border-border-default px-2.5 py-3">
      <p className="t-mono-caps m-0 text-text-secondary">VERSION</p>
      <p className="m-0 flex items-center gap-2">
        <span className="t-mono-sm text-text-primary">{version ?? "-"}</span>
        <Badge>{STAGE}</Badge>
      </p>
      {status === "latest" && <p className="t-body-sm m-0 text-text-secondary">Up to date</p>}
      {newer && (
        <button type="button" onClick={() => setOpen(true)} className="t-body-sm text-text-signal hover:text-text-primary">
          {newer} is available
        </button>
      )}
    </div>
  );
}

/** Left column of the PDF page (Figma 127:631): the suite, to switch between apps. */
export function SuiteList() {
  const home = { name: "Home", icon: House, tag: `${MOD_LABEL} 1`, open: () => useUi.getState().setScreen("home") };
  return (
    <aside className="flex w-55 shrink-0 flex-col gap-1 overflow-hidden bg-bg-base px-3 py-4">
      <p className="t-mono-caps pb-2 text-text-secondary">SUITE</p>
      {[home, ...APPS].map((app) => {
        const active = app.name === "PDF";
        return (
          <button
            key={app.name}
            type="button"
            disabled={!app.open}
            title={app.open ? undefined : "Not available yet"}
            aria-current={active ? "page" : undefined}
            onClick={app.open}
            className={`flex items-center gap-2.5 border px-2.5 py-2 text-left transition-colors duration-150 ${
              active ? "border-border-default bg-bg-raised" : "border-transparent enabled:hover:bg-bg-hover"
            }`}
          >
            <Icon icon={app.icon} className={active ? "text-icon-active" : "text-icon-default"} />
            <span className={`t-label-md ${active ? "text-text-primary" : "text-text-secondary"}`}>{app.name}</span>
            <span className="flex-1" />
            <span className="t-mono-caps text-text-secondary">{app.tag}</span>
          </button>
        );
      })}
      <span className="flex-1" />
      <VersionCard />
    </aside>
  );
}
