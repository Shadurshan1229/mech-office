import type { ReactNode } from "react";
import { X } from "lucide-react";
import { Icon } from "../components/Icon";
import { useUi } from "../store/ui";
import { TitleBar } from "./TitleBar";
import { Toolbar } from "./Toolbar";
import { StatusBar } from "./StatusBar";
import { UpdateWindow } from "./UpdatePanel";

/** Error under the toolbar, one line per problem. Stays until dismissed or the next open. */
function Notice() {
  const notice = useUi((s) => s.notice);
  const clear = useUi((s) => s.clearNotice);
  if (!notice) return null;
  return (
    <div className="shrink-0 bg-bg-base p-2">
      <div role="alert" className="flex items-start gap-3 border border-border-error bg-bg-error-subtle py-2 pr-2 pl-3">
        <p className="t-body-sm max-h-24 min-w-0 flex-1 overflow-y-auto break-words whitespace-pre-line text-text-primary">{notice}</p>
        <button type="button" aria-label="Dismiss" onClick={clear} className="flex size-5 shrink-0 items-center justify-center text-icon-default hover:bg-bg-hover">
          <Icon icon={X} size={12} />
        </button>
      </div>
    </div>
  );
}

function Tip() {
  const tip = useUi((s) => s.tip);
  if (!tip) return null;
  return (
    <p role="status" className="t-body-sm pointer-events-none absolute bottom-6 left-1/2 z-30 m-0 max-w-[80%] -translate-x-1/2 truncate bg-bg-inverse px-4 py-2.5 text-text-inverse">
      {tip}
    </p>
  );
}

/**
 * Window frame: title bar, toolbar, screen, status bar.
 * Dividers are 1 px gaps over --border-default, so no element carries a one-side border.
 */
export function AppShell({
  children,
  title,
  toolbarMeta,
  status,
}: {
  children: ReactNode;
  title?: string;
  toolbarMeta?: string;
  status: { path: string; meta?: string; right?: string };
}) {
  const dragging = useUi((s) => s.dragging && s.screen !== "launcher" && s.screen !== "home");
  const dropLabel = useUi((s) =>
    s.screen === "images"
      ? "Drop images to add them as pages"
      : s.screen === "workspace" && s.tool === "merge"
        ? "Drop to append these files"
        : "Drop to open in a new tab",
  );
  return (
    <div className="flex h-full flex-col gap-px bg-border-default">
      <TitleBar title={title} />
      <Toolbar meta={toolbarMeta} />
      <Notice />
      <main className="relative flex min-h-0 flex-1 bg-bg-base">
        {children}
        <Tip />
        {dragging && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center border border-border-signal bg-bg-signal-subtle">
            <p className="t-label-lg bg-bg-inverse px-4 py-2.5 text-text-inverse">{dropLabel}</p>
          </div>
        )}
      </main>
      <StatusBar {...status} />
      <UpdateWindow />
    </div>
  );
}
