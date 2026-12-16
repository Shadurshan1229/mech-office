import { ArrowUp } from "lucide-react";
import { AppKey } from "../components/AppKey";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { Modal } from "../components/Modal";
import { useAppVersion } from "../lib/appInfo";
import { noteLines } from "../lib/releaseNotes";
import { useUpdates } from "../store/updates";

function WhatsNew() {
  const lines = noteLines(useUpdates((s) => s.notes));
  if (lines.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="t-mono-caps m-0 text-text-secondary">WHAT IS NEW</h3>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {lines.map((line, i) => (
          <li key={i} className="t-body-sm flex gap-2.5 text-text-primary">
            <span aria-hidden className="mt-1.75 size-1.5 shrink-0 bg-data-signal" />
            <span className="min-w-0 break-words">{line}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** On the home screen while a newer version waits. "Later" puts it away until the next start. */
export function UpdateCard() {
  const { status, version, hidden, open, install, later } = useUpdates();
  const current = useAppVersion();
  if (status !== "available" || hidden || open) return null;
  return (
    <section aria-label="Update" className="flex shrink-0 flex-col gap-4 border border-border-signal bg-bg-base p-5">
      <div className="flex items-center gap-4">
        <AppKey className="size-12" />
        <div role="status" className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="t-mono-caps m-0 text-text-signal">NEW VERSION</p>
          <p className="t-display-sm m-0 text-text-primary">MECH Office {version}</p>
          <p className="t-body-sm m-0 text-text-secondary">You have {current ?? "an older version"}. Updating takes a moment and restarts the app.</p>
        </div>
        <Button variant="ghost" onClick={later}>
          Later
        </Button>
        <Button variant="signal" onClick={() => void install()}>
          Update now
        </Button>
      </div>
      <WhatsNew />
    </section>
  );
}

/** In the toolbar of every screen, so that an update is in reach but never in the way. */
export function UpdateButton() {
  const { version, setOpen } = useUpdates();
  if (!version) return null;
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className="t-label-md flex h-7 shrink-0 items-center gap-1.5 border border-border-signal bg-bg-signal-subtle px-2.5 whitespace-nowrap text-text-primary transition-colors duration-150 hover:bg-bg-hover"
    >
      <Icon icon={ArrowUp} size={14} className="text-icon-active" />
      Update to {version}
    </button>
  );
}

/** The same news as a window, from the toolbar. Stays open while the update downloads. */
export function UpdateWindow() {
  const { status, version, progress, open, setOpen, install } = useUpdates();
  const current = useAppVersion();
  if (!open || !version) return null;
  const installing = status === "installing";
  const percent = progress === null ? null : Math.round(progress * 100);
  return (
    <Modal title={`MECH Office ${version}`} hint={current ? `YOU HAVE ${current}` : "NEW VERSION"} onClose={() => !installing && setOpen(false)}>
      <div className="flex flex-col gap-5 p-5">
        <WhatsNew />
        {installing ? (
          <div className="flex flex-col gap-2">
            <p role="status" className="t-body-sm m-0 text-text-primary">
              {percent === 100 ? "Installing. The app restarts by itself." : `Downloading${percent === null ? "" : `, ${percent}%`}`}
            </p>
            <div className="h-1 w-full bg-data-track" role="presentation">
              <div className="h-1 bg-data-signal transition-[width] duration-150" style={{ width: `${percent ?? 0}%` }} />
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <p className="t-body-sm m-0 min-w-0 flex-1 text-text-secondary">Restarts the app. Your files and settings stay as they are.</p>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Later
            </Button>
            <Button data-first variant="signal" onClick={() => void install()}>
              Update now
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
