import { LayoutGrid, Plus } from "lucide-react";
import { Icon } from "../components/Icon";
import { useUi } from "../store/ui";
import { AppearanceMenu } from "./AppearanceMenu";

const Sep = () => <span className="h-5 w-px shrink-0 bg-border-default" aria-hidden />;

/** Toolbar (Figma 127:617): home, (doc tabs from Phase 2), meta text, settings. 48 px. */
export function Toolbar({ meta }: { meta?: string }) {
  const screen = useUi((s) => s.screen);
  const setScreen = useUi((s) => s.setScreen);
  const home = screen === "launcher";

  return (
    <nav className="flex h-12 shrink-0 items-center gap-1.5 overflow-visible bg-bg-base px-3">
      <button
        type="button"
        aria-label="Home"
        aria-current={home ? "page" : undefined}
        onClick={() => setScreen("launcher")}
        className={`flex size-7 shrink-0 items-center justify-center transition-colors duration-150 ${
          home ? "bg-bg-inverse text-text-inverse" : "text-icon-default hover:bg-bg-hover"
        }`}
      >
        <Icon icon={LayoutGrid} />
      </button>
      <Sep />
      {/* Doc tabs go here in Phase 2. New-tab is shown per Figma but not wired yet. */}
      <button
        type="button"
        aria-label="New tab"
        aria-disabled
        tabIndex={-1}
        className="flex size-7 shrink-0 items-center justify-center text-icon-muted"
      >
        <Icon icon={Plus} />
      </button>
      <span className="flex-1" />
      {meta && <span className="t-mono-caps whitespace-nowrap text-text-muted">{meta}</span>}
      {meta && <Sep />}
      <AppearanceMenu />
    </nav>
  );
}
