import { FileText, X } from "lucide-react";
import { Icon } from "../components/Icon";
import { useDocuments } from "../store/documents";
import { closeTab } from "./openFiles";
import { useUi } from "../store/ui";

/** Open documents (Figma 129:981). Active tab = raised fill + full border. Tabs shrink to fit. */
export function DocTabs() {
  const docs = useDocuments((s) => s.docs);
  const activeId = useDocuments((s) => s.activeId);
  const activate = useDocuments((s) => s.activate);
  const inWorkspace = useUi((s) => s.screen === "workspace");

  return docs.filter((d) => !d.hidden).map((doc) => {
    const active = inWorkspace && doc.docId === activeId;
    return (
      <div
        key={doc.docId}
        title={doc.path}
        onAuxClick={(e) => e.button === 1 && void closeTab(doc.docId)}
        className={`flex min-w-16 max-w-55 items-center border transition-colors duration-150 ${
          active ? "border-border-default bg-bg-raised" : "border-transparent hover:bg-bg-hover"
        }`}
      >
        <button
          type="button"
          aria-current={active ? "page" : undefined}
          onClick={() => activate(doc.docId)}
          className="flex min-w-0 items-center gap-2 py-1.5 pl-2.5"
        >
          <Icon icon={FileText} className={`shrink-0 ${active ? "text-icon-active" : "text-icon-default"}`} />
          <span className={`t-mono-sm truncate ${active ? "text-text-primary" : "text-text-secondary"}`}>{doc.name}</span>
        </button>
        <button
          type="button"
          aria-label={`Close ${doc.name}`}
          onClick={() => void closeTab(doc.docId)}
          className="mx-1 flex size-5 shrink-0 items-center justify-center text-icon-default hover:bg-bg-panel"
        >
          <Icon icon={X} size={12} />
        </button>
      </div>
    );
  });
}
