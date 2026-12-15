import { Download } from "lucide-react";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { useUpdates } from "../store/updates";

/** Under the toolbar on every screen while a newer version is waiting. */
export function UpdateBar() {
  const { status, version, progress, hidden, install, later } = useUpdates();
  const installing = status === "installing";
  if (hidden || !version || (status !== "available" && !installing)) return null;
  return (
    <div className="shrink-0 bg-bg-base p-2">
      <div role="status" className="flex items-center gap-3 border border-border-default bg-bg-raised py-2 pr-2 pl-3">
        <Icon icon={Download} className="shrink-0 text-icon-active" />
        <p className="t-body-sm m-0 min-w-0 flex-1 text-text-primary">
          {!installing && `MECH Office ${version} is available. Updating restarts the app.`}
          {installing && (progress === null ? "Downloading the update" : `Downloading the update, ${Math.round(progress * 100)}%`)}
        </p>
        {!installing && (
          <Button variant="ghost" onClick={later}>
            Later
          </Button>
        )}
        <Button disabled={installing} onClick={() => void install()}>
          {installing ? "Updating" : "Update now"}
        </Button>
      </div>
    </div>
  );
}
