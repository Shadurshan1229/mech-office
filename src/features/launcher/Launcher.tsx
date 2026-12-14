import { DropZone } from "./DropZone";
import { MOCK_RECENT } from "./mock";
import { RecentList } from "./RecentList";
import { SuiteList } from "./SuiteList";
import { ToolGrid } from "./ToolGrid";

/** PDF / Launcher - Desktop (Figma 127:575). Static in Phase 1. */
export function Launcher() {
  return (
    <div className="flex min-h-0 flex-1 gap-px bg-border-default">
      <SuiteList />
      <div className="flex min-w-0 flex-1 flex-col gap-5 overflow-y-auto bg-bg-raised px-10 pt-7 pb-8">
        <header className="flex flex-col gap-1.5">
          <p className="t-mono-caps text-text-signal">MECH PDF · V1</p>
          <h1 className="t-display-lg m-0 text-text-primary">Drop a file. Pick a tool. Done.</h1>
        </header>
        <DropZone />
        <ToolGrid />
      </div>
      <RecentList files={MOCK_RECENT} />
    </div>
  );
}
