import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Copy, Minus, Square, X } from "lucide-react";
import { Icon } from "../components/Icon";
import { IN_TAURI } from "./platform";

/** Windows-only in-window controls. macOS uses native traffic lights instead. */
export function WindowControls() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!IN_TAURI) return;
    const win = getCurrentWindow();
    let unlisten: (() => void) | undefined;
    const refresh = () => win.isMaximized().then(setMaximized).catch(() => {});
    refresh();
    win
      .onResized(refresh)
      .then((u) => (unlisten = u))
      .catch(() => {});
    return () => unlisten?.();
  }, []);

  const act = (fn: () => Promise<void>) => () => {
    if (IN_TAURI) fn().catch(() => {});
  };
  const win = IN_TAURI ? getCurrentWindow() : null;

  const base = "flex size-5.5 items-center justify-center transition-colors duration-150";
  return (
    <div className="flex shrink-0 gap-1">
      <button
        type="button"
        aria-label="Minimise"
        onClick={act(() => win!.minimize())}
        className={`${base} bg-bg-hover text-text-secondary hover:bg-bg-panel-strong`}
      >
        <Icon icon={Minus} size={12} />
      </button>
      <button
        type="button"
        aria-label={maximized ? "Restore" : "Maximise"}
        onClick={act(() => win!.toggleMaximize())}
        className={`${base} bg-bg-hover text-text-secondary hover:bg-bg-panel-strong`}
      >
        <Icon icon={maximized ? Copy : Square} size={12} />
      </button>
      <button
        type="button"
        aria-label="Close"
        onClick={act(() => win!.close())}
        className={`${base} bg-bg-signal text-text-on-signal hover:bg-bg-signal-hover`}
      >
        <Icon icon={X} size={12} />
      </button>
    </div>
  );
}
