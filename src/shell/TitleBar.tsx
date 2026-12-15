import { AppKey } from "../components/AppKey";
import { Badge } from "../components/Badge";
import { NATIVE_WINDOW_CONTROLS } from "./platform";
import { WindowControls } from "./WindowControls";

/**
 * Office / Title bar (Figma 126:598). 38 px.
 * Windows: icon and title left, in-window controls right.
 * macOS: icon and title centred on the window. The left column stays empty for the native
 * traffic lights, and leaves no odd gap in fullscreen, where macOS hides them.
 * Every non-interactive child carries data-tauri-drag-region so the whole bar drags.
 */
export function TitleBar({ title = "MECH OFFICE" }: { title?: string }) {
  const chip = (
    <span data-tauri-drag-region className="flex shrink-0 justify-self-end">
      <Badge dot="positive">LOCAL · OFFLINE</Badge>
    </span>
  );
  const identity = (
    <div data-tauri-drag-region className="flex min-w-0 flex-1 items-center gap-2.5">
      <span data-tauri-drag-region className="flex">
        <AppKey />
      </span>
      <p data-tauri-drag-region className="t-mono-caps min-w-0 truncate text-text-primary">
        {title}
      </p>
    </div>
  );

  if (NATIVE_WINDOW_CONTROLS) {
    return (
      <header
        data-tauri-drag-region
        className="grid h-9.5 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2.5 overflow-hidden bg-bg-base px-3"
      >
        {/* Traffic lights: at least 76 px, so a long title can never run under them. */}
        <span data-tauri-drag-region className="h-full min-w-19" />
        {identity}
        {chip}
      </header>
    );
  }

  return (
    <header
      data-tauri-drag-region
      className="flex h-9.5 shrink-0 items-center gap-2.5 overflow-hidden bg-bg-base pr-1.5 pl-3"
    >
      {identity}
      {chip}
      <WindowControls />
    </header>
  );
}
