import { Download, House, Plus, Redo2, Undo2 } from "lucide-react";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { useBoards } from "../store/boards";
import { useActiveDocument } from "../store/documents";
import { useJob } from "../store/job";
import { saveBoard } from "../store/saveActions";
import { useUi } from "../store/ui";
import { DocTabs } from "./DocTabs";
import { pickAndOpen } from "./openFiles";
import { SettingsButton } from "./SettingsButton";
import { UpdateButton } from "./UpdatePanel";

const Sep = () => <span className="h-5 w-px shrink-0 bg-border-default" aria-hidden />;

/** Undo, redo and save (Figma 129:959). They act on the merge board; other tools change nothing in place. */
function DocumentActions() {
  const docId = useActiveDocument()?.docId;
  const editing = useUi((s) => s.screen === "workspace" && s.tool === "merge");
  const board = useBoards((s) => (docId && editing ? s.boards[docId] : undefined));
  const { undo, redo } = useBoards.getState();
  const busy = useJob((s) => s.job?.status === "running");
  const hasPages = board?.plan.some((s) => s.pages.length > 0) ?? false;
  return (
    <>
      {[
        { icon: Undo2, label: "Undo", run: undo, enabled: board && board.past.length > 0 },
        { icon: Redo2, label: "Redo", run: redo, enabled: board && board.future.length > 0 },
      ].map(({ icon, label, run, enabled }) => (
        <button
          key={label}
          type="button"
          disabled={!enabled}
          aria-label={label}
          title={label}
          onClick={() => docId && run(docId)}
          className="flex size-7 shrink-0 items-center justify-center text-icon-default transition-colors duration-150 hover:bg-bg-hover disabled:text-icon-muted disabled:hover:bg-transparent"
        >
          <Icon icon={icon} />
        </button>
      ))}
      <Sep />
      <Button variant="secondary" icon={Download} disabled={!hasPages || busy} onClick={() => docId && void saveBoard(docId, true)}>
        Save as
      </Button>
    </>
  );
}

/** Toolbar (Figma 127:617, 129:974): home, doc tabs, then launcher meta or document actions. 48 px. */
export function Toolbar({ meta }: { meta?: string }) {
  const screen = useUi((s) => s.screen);
  const setScreen = useUi((s) => s.setScreen);
  const home = screen === "home";
  const start = home || screen === "launcher";

  return (
    <nav className="flex h-12 shrink-0 items-center gap-1.5 overflow-visible bg-bg-base px-3">
      <button
        type="button"
        aria-label="Home"
        aria-current={home ? "page" : undefined}
        onClick={() => setScreen("home")}
        className={`flex size-7 shrink-0 items-center justify-center transition-colors duration-150 ${
          home ? "bg-bg-inverse text-text-inverse" : "text-icon-default hover:bg-bg-hover"
        }`}
      >
        <Icon icon={House} />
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
      <UpdateButton />
      {screen === "settings" || screen === "markdown" || screen === "office" ? null : start ? (
        <>
          {meta && <span className="t-mono-caps whitespace-nowrap text-text-secondary">{meta}</span>}
          {meta && <Sep />}
          <SettingsButton />
        </>
      ) : (
        <DocumentActions />
      )}
    </nav>
  );
}
