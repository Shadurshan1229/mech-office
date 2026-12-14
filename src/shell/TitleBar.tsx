import { AppKey } from "../components/AppKey";
import { Badge } from "../components/Badge";
import { NATIVE_WINDOW_CONTROLS } from "./platform";
import { WindowControls } from "./WindowControls";

/**
 * Office / Title bar (Figma 126:598). 38 px.
 * Windows: custom bar, drag region, in-window controls on the right.
 * macOS: overlay title bar, native traffic lights live in the 76 px left inset.
 * Every non-interactive child carries data-tauri-drag-region so the whole bar drags.
 */
export function TitleBar({ title = "MECH OFFICE" }: { title?: string }) {
  return (
    <header
      data-tauri-drag-region
      className={`flex h-9.5 shrink-0 items-center gap-2.5 overflow-hidden bg-bg-base ${
        NATIVE_WINDOW_CONTROLS ? "pr-3 pl-19" : "pr-1.5 pl-3"
      }`}
    >
      <span data-tauri-drag-region className="flex">
        <AppKey />
      </span>
      <p data-tauri-drag-region className="t-mono-caps min-w-0 flex-1 truncate text-text-primary">
        {title}
      </p>
      <span data-tauri-drag-region className="flex">
        <Badge dot="positive">LOCAL · OFFLINE</Badge>
      </span>
      {!NATIVE_WINDOW_CONTROLS && <WindowControls />}
    </header>
  );
}
