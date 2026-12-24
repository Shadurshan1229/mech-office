import { FileImage, FilePen, FileSpreadsheet, FileText, FileX, Monitor, Settings, Type, X, type LucideIcon } from "lucide-react";
import { Icon } from "../components/Icon";
import { useDocuments } from "../store/documents";
import { useImageBoard } from "../store/imageBoard";
import { isDirty, useMarkdown } from "../store/markdown";
import { isUnsaved, useOffice } from "../store/office";
import { useUi } from "../store/ui";
import { closeImages, closeSettings, closeTab } from "./openFiles";

const OFFICE_ICON = { write: Type, grid: FileSpreadsheet, deck: Monitor };

function Tab({
  icon,
  name,
  title,
  active,
  onOpen,
  onClose,
}: {
  icon: LucideIcon;
  name: string;
  title: string;
  active: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  return (
    <div
      title={title}
      onAuxClick={(e) => e.button === 1 && onClose()}
      className={`flex max-w-55 items-center border transition-colors duration-150 ${
        active ? "shrink-0 border-border-default bg-bg-raised" : "min-w-16 border-transparent hover:bg-bg-hover"
      }`}
    >
      <button
        type="button"
        aria-current={active ? "page" : undefined}
        onClick={onOpen}
        className="flex min-w-0 items-center gap-2 py-1.5 pl-2.5"
      >
        <Icon icon={icon} className={`shrink-0 ${active ? "text-icon-active" : "text-icon-default"}`} />
        <span className={`t-mono-sm truncate ${active ? "text-text-primary" : "text-text-secondary"}`}>{name}</span>
      </button>
      <button
        type="button"
        aria-label={`Close ${name}`}
        onClick={onClose}
        className="mx-1 flex size-5 shrink-0 items-center justify-center text-icon-default hover:bg-bg-panel"
      >
        <Icon icon={X} size={12} />
      </button>
    </div>
  );
}

/** Open documents (Figma 129:981). Active tab = raised fill + full border. Tabs shrink to fit, all but the active one. */
export function DocTabs() {
  const docs = useDocuments((s) => s.docs);
  const activeId = useDocuments((s) => s.activeId);
  const gone = useDocuments((s) => s.gone);
  const activate = useDocuments((s) => s.activate);
  const screen = useUi((s) => s.screen);
  const setScreen = useUi((s) => s.setScreen);
  const settingsOpen = useUi((s) => s.settingsOpen);
  const images = useImageBoard((s) => s.images.length);
  const markdown = useMarkdown();
  const office = useOffice();

  return (
    <>
      {docs
        .filter((d) => !d.hidden)
        .map((doc) => (
          <Tab
            key={doc.docId}
            icon={gone.has(doc.path) ? FileX : FileText}
            name={doc.name}
            title={gone.has(doc.path) ? `${doc.path}\nMoved or deleted` : doc.path}
            active={screen === "workspace" && doc.docId === activeId}
            onOpen={() => activate(doc.docId)}
            onClose={() => void closeTab(doc.docId)}
          />
        ))}
      {markdown.docs.map((doc) => (
        <Tab
          key={doc.id}
          icon={FilePen}
          name={isDirty(doc) ? `* ${doc.name}` : doc.name}
          title={`${doc.path ?? doc.name}${isDirty(doc) ? "\nNot saved" : ""}`}
          active={screen === "markdown" && doc.id === markdown.activeId}
          onOpen={() => markdown.activate(doc.id)}
          onClose={() => void markdown.close(doc.id)}
        />
      ))}
      {office.docs.map((doc) => (
        <Tab
          key={doc.id}
          icon={OFFICE_ICON[doc.app]}
          name={isUnsaved(doc) ? `* ${doc.name}` : doc.name}
          title={`${doc.copy ?? doc.source ?? doc.name}${isUnsaved(doc) ? "\nNot saved" : ""}`}
          active={screen === "office" && doc.id === office.activeId}
          onOpen={() => office.activate(doc.id)}
          onClose={() => void office.close(doc.id)}
        />
      ))}
      {(images > 0 || screen === "images") && (
        <Tab
          icon={FileImage}
          name="Images to PDF"
          title={`Images to PDF, ${images} ${images === 1 ? "image" : "images"}`}
          active={screen === "images"}
          onOpen={() => setScreen("images")}
          onClose={closeImages}
        />
      )}
      {settingsOpen && (
        <Tab
          icon={Settings}
          name="Settings"
          title="Settings"
          active={screen === "settings"}
          onOpen={() => setScreen("settings")}
          onClose={closeSettings}
        />
      )}
    </>
  );
}
