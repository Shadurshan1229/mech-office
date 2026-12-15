import { Download, LayoutGrid, Plus, Redo2, Undo2 } from "lucide-react";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { useUi } from "../store/ui";
import { AppearanceMenu } from "./AppearanceMenu";
import { DocTabs } from "./DocTabs";
import { pickAndOpen } from "./openFiles";

const Sep = () => <span className="h-5 w-px shrink-0 bg-border-default" aria-hidden />;

/** Undo, redo and save (Figma 129:959). Nothing changes a document until Phase 3, so they stay disabled. */
function DocumentActions() {
  return (
    <>
      {[
        { icon: Undo2, label: "Undo" },
        { icon: Redo2, label: "Redo" },
      ].map(({ icon, label }) => (
        <button key={label} type="button" disabled aria-label={label} className="flex size-7 shrink-0 items-center justify-center text-icon-muted">
          <Icon icon={icon} />
        </button>
      ))}
      <Sep />
      <Button variant="secondary" icon={Download} disabled>
        Save as
      </Button>
    </>
  );
}

/** Toolbar (Figma 127:617, 129:974): home, doc tabs, then launcher meta or document actions. 48 px. */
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
      <div className="flex min-w-0 items-center gap-1.5 overflow-hidden">
        <DocTabs />
      </div>
      <button
        type="button"
        aria-label="Open a file in a new tab"
        onClick={() => void pickAndOpen()}
        className="flex size-7 shrink-0 items-center justify-center text-icon-default transition-colors duration-150 hover:bg-bg-hover"
      >
        <Icon icon={Plus} />
      </button>
      <span className="flex-1" />
      {home ? (
        <>
          {meta && <span className="t-mono-caps whitespace-nowrap text-text-muted">{meta}</span>}
          {meta && <Sep />}
          <AppearanceMenu />
        </>
      ) : (
        <DocumentActions />
      )}
    </nav>
  );
}
