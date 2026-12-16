import { useCallback, useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import type { Command } from "@codemirror/view";
import {
  Bold,
  Code,
  FileCode,
  FilePlus,
  FolderOpen,
  Heading,
  Image,
  Italic,
  Link,
  List,
  ListOrdered,
  ListTodo,
  Quote,
  Save,
  Share,
  Strikethrough,
  Table,
  type LucideIcon,
} from "lucide-react";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { Segmented } from "../../components/Segmented";
import { toEngineError } from "../../lib/engine";
import { markdownPicture, markdownRelative, openMarkdown } from "../../lib/markdownFile";
import { fileName } from "../../lib/format";
import { pickMarkdown } from "../../shell/openFiles";
import { IS_MAC, MOD_LABEL } from "../../shell/platform";
import { isDirty, useMarkdown, type MarkdownDoc } from "../../store/markdown";
import { useUi } from "../../store/ui";
import { MarkdownPreview } from "../preview/MarkdownPreview";
import { FORMAT } from "./editing";
import { Editor, front } from "./Editor";
import { ExportWindow } from "./ExportWindow";
import { htmlToMarkdown } from "./fromHtml";
import { editorFollows, pageFollows } from "./scrolling";

const notice = (text: string) => useUi.getState().showNotice(text);

/** Opens an HTML file as a new Markdown document. The HTML file stays as it is. */
async function convertHtml(): Promise<void> {
  try {
    const path = await open({ filters: [{ name: "Web page", extensions: ["html", "htm"] }] });
    if (!path) return;
    const text = htmlToMarkdown((await openMarkdown(path)).text);
    if (text) useMarkdown.getState().create(text, fileName(path).replace(/\.html?$/i, ".md"));
    else notice(`There is no text in ${fileName(path)}.`);
  } catch (e) {
    notice(`The page could not be converted: ${toEngineError(e).message}`);
  }
}

/** Links a picture that lies near the document. It is not copied. */
async function insertPicture(doc: MarkdownDoc): Promise<void> {
  if (!doc.path) return notice("Save the document first. A picture is linked by its place next to the document.");
  try {
    const picture = await open({
      defaultPath: doc.path.replace(/[\\/][^\\/]*$/, ""),
      filters: [{ name: "Pictures", extensions: ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"] }],
    });
    if (!picture) return;
    const address = await markdownRelative(doc.path, picture);
    if (address === null) return notice("This picture is on another drive. Put it in the folder of the document, then add it.");
    const name = fileName(picture).replace(/\.[^.]+$/, "");
    const { view } = front;
    if (!view) return;
    view.dispatch(view.state.replaceSelection(`![${name}](${address.split("/").map(encodeURIComponent).join("/")})`), { userEvent: "input" });
    view.focus();
  } catch (e) {
    notice(`The picture could not be added: ${toEngineError(e).message}`);
  }
}

const FORMATS: { label: string; icon: LucideIcon; run: Command; gap?: boolean }[] = [
  { label: "Heading", icon: Heading, run: FORMAT.heading },
  { label: `Bold (${MOD_LABEL} B)`, icon: Bold, run: FORMAT.bold },
  { label: `Italic (${MOD_LABEL} I)`, icon: Italic, run: FORMAT.italic },
  { label: "Strikethrough", icon: Strikethrough, run: FORMAT.strike },
  { label: "List", icon: List, run: FORMAT.bullet, gap: true },
  { label: "Numbered list", icon: ListOrdered, run: FORMAT.number },
  { label: "Task list", icon: ListTodo, run: FORMAT.task },
  { label: "Quote", icon: Quote, run: FORMAT.quote, gap: true },
  { label: `Link (${MOD_LABEL} K)`, icon: Link, run: FORMAT.link },
  { label: "Code", icon: Code, run: FORMAT.code },
  { label: "Table", icon: Table, run: FORMAT.table },
];

function Tool({ label, icon, onClick }: { label: string; icon: LucideIcon; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      // The text keeps its focus and selection.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="flex size-8 shrink-0 items-center justify-center text-icon-default transition-colors duration-150 hover:bg-bg-hover"
    >
      <Icon icon={icon} />
    </button>
  );
}

function FormatBar({ doc }: { doc: MarkdownDoc }) {
  return (
    <div role="toolbar" aria-label="Format" className="flex shrink-0 items-center gap-0.5 bg-bg-base px-3 py-1">
      {FORMATS.map(({ label, icon, run, gap }) => (
        <span key={label} className={gap ? "ml-3" : ""}>
          <Tool
            label={label}
            icon={icon}
            onClick={() => {
              if (!front.view) return;
              run(front.view);
              front.view.focus();
            }}
          />
        </span>
      ))}
      <Tool label="Picture" icon={Image} onClick={() => void insertPicture(doc)} />
    </div>
  );
}

/** Shown when somebody else changed the file while there are changes here. */
function Conflict({ doc }: { doc: MarkdownDoc }) {
  const { reload, keepMine } = useMarkdown.getState();
  return (
    <div role="alert" className="flex shrink-0 items-center gap-2 bg-bg-warning-subtle py-1.5 pr-1.5 pl-3">
      <p className="t-body-sm m-0 min-w-0 flex-1 text-text-primary">
        Another program changed this file. Your changes are not saved yet. Which version do you want to keep?
      </p>
      <Button variant="ghost" onClick={() => void reload(doc.id)}>
        Use the file
      </Button>
      <Button variant="secondary" onClick={() => void keepMine(doc.id)}>
        Keep mine
      </Button>
    </div>
  );
}

/** The page follows the text a moment later, so that typing stays smooth in long documents. */
function useDelayed(text: string, key: string): string {
  const [shown, setShown] = useState({ key, text });
  useEffect(() => {
    const timer = setTimeout(() => setShown({ key, text }), Math.min(120 + text.length / 2000, 800));
    return () => clearTimeout(timer);
  }, [key, text]);
  // Another document appears at once.
  return shown.key === key ? shown.text : text;
}

/** Write Markdown, see the page beside it, and export it (ADR-017). Not in Figma: built from existing parts. */
export function MarkdownScreen({ doc }: { doc: MarkdownDoc }) {
  const view = useMarkdown((s) => s.view);
  const { setView, create, save } = useMarkdown.getState();
  const [exporting, setExporting] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  /** The side that the user moves. The other one follows, and must not answer. */
  const leader = useRef<"editor" | "page">("editor");
  const text = useDelayed(doc.text, `${doc.id}:${doc.loads}`);
  const { id, path } = doc;

  const findPicture = useCallback((address: string) => (path ? markdownPicture(path, address) : Promise.resolve(null)), [path]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(IS_MAC ? e.metaKey : e.ctrlKey) || e.altKey || document.querySelector("dialog[open]")) return;
      const key = e.key.toLowerCase();
      if (key === "s") void (e.repeat || save(id, e.shiftKey));
      else if (key === "n" && !e.shiftKey) void (e.repeat || create());
      else if (key === "e" && !e.shiftKey) setExporting(true);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id, save, create]);

  const lead = (e: { target: EventTarget }) => {
    leader.current = page.current?.contains(e.target as Node) ? "page" : "editor";
  };
  const follow = (moved: "editor" | "page") => {
    if (leader.current !== moved || !front.view || !page.current) return;
    (moved === "editor" ? pageFollows : editorFollows)(front.view, page.current);
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-px bg-border-default">
      <div className="flex shrink-0 items-center gap-1 bg-bg-base px-1.5 py-1">
        <Button variant="ghost" icon={FilePlus} onClick={() => create()}>
          New
        </Button>
        <Button variant="ghost" icon={FolderOpen} onClick={() => void pickMarkdown()}>
          Open
        </Button>
        <Button variant="ghost" icon={FileCode} title="Opens a web page as a new Markdown document" onClick={() => void convertHtml()}>
          From HTML
        </Button>
        <span className="flex-1" />
        <div className="w-64">
          <Segmented
            label="View"
            value={view}
            options={[
              { value: "write", label: "Write" },
              { value: "both", label: "Both" },
              { value: "read", label: "Read" },
            ]}
            onChange={setView}
          />
        </div>
        <span className="flex-1" />
        <Button variant="secondary" icon={Save} disabled={path !== null && !isDirty(doc)} onClick={() => void save(id)}>
          Save
        </Button>
        <Button variant="signal" icon={Share} disabled={!doc.text.trim()} onClick={() => setExporting(true)}>
          Export
        </Button>
      </div>
      {doc.conflict && <Conflict doc={doc} />}
      {view !== "read" && <FormatBar doc={doc} />}
      <div
        onPointerMoveCapture={lead}
        onWheelCapture={lead}
        onPointerDownCapture={lead}
        onKeyDownCapture={lead}
        className="flex min-h-0 flex-1 gap-px"
      >
        {view !== "read" && <Editor doc={doc} onScroll={() => follow("editor")} />}
        {view !== "write" && (
          <MarkdownPreview
            key={`${id}:${view}`}
            text={text}
            findPicture={findPicture}
            beside={view === "both"}
            scroller={page}
            onScroll={() => follow("page")}
          />
        )}
      </div>
      {exporting && <ExportWindow doc={doc} onClose={() => setExporting(false)} />}
    </div>
  );
}
