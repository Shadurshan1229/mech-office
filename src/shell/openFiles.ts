import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ask, open, type DialogFilter } from "@tauri-apps/plugin-dialog";
import { openPreviews, takeOpenedFiles } from "../lib/engine";
import { hasUnsavedWork } from "../store/boards";
import { activeDocument, useDocuments } from "../store/documents";
import { activeMarkdown, isDirty, settleMarkdown, useMarkdown } from "../store/markdown";
import { isImage, useImageBoard } from "../store/imageBoard";
import { startSession } from "../store/session";
import { useSign } from "../store/sign";
import { useUi, type Tool } from "../store/ui";
import { CODE_EXTENSIONS, IMAGE_EXTENSIONS, IN_TAURI, MARKDOWN_EXTENSIONS, SLIDE_EXTENSIONS, TABLE_EXTENSIONS, WORD_EXTENSIONS } from "./platform";

const PDF: DialogFilter = { name: "PDF", extensions: ["pdf"] };
const IMAGES: DialogFilter = { name: "Images", extensions: IMAGE_EXTENSIONS };
const TABLES: DialogFilter = { name: "Spreadsheets", extensions: TABLE_EXTENSIONS };
const SLIDES: DialogFilter = { name: "Presentations", extensions: SLIDE_EXTENSIONS };
const WORD: DialogFilter = { name: "Word documents", extensions: WORD_EXTENSIONS };
const TEXT: DialogFilter = { name: "Markdown, text and code", extensions: [...MARKDOWN_EXTENSIONS, ...CODE_EXTENSIONS] };
/** Files that only the preview window can show. */
const PREVIEW_ONLY = [...WORD_EXTENSIONS, ...TABLE_EXTENSIONS, ...SLIDE_EXTENSIONS, ...CODE_EXTENSIONS];
const ALL: DialogFilter = { name: "All supported files", extensions: ["pdf", ...MARKDOWN_EXTENSIONS, ...PREVIEW_ONLY, ...IMAGE_EXTENSIONS] };
const MARKDOWN: DialogFilter = { name: "Markdown and text", extensions: [...MARKDOWN_EXTENSIONS, "txt"] };

const isOneOf = (path: string, extensions: string[]) => extensions.some((e) => path.toLowerCase().endsWith(`.${e}`));
const isPreviewOnly = (path: string) => isOneOf(path, PREVIEW_ONLY);
const isMarkdown = (path: string) => isOneOf(path, MARKDOWN_EXTENSIONS);

let picking = false;

async function pick(use: (paths: string[]) => Promise<void>, ...filters: DialogFilter[]): Promise<void> {
  if (!IN_TAURI || picking) return;
  picking = true;
  try {
    const picked = await open({ multiple: true, filters: filters.length > 0 ? filters : [PDF] });
    if (picked) await use(picked);
  } catch (e) {
    useUi.getState().showNotice(`The file dialog could not open: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    picking = false;
  }
}

/** Puts images on the images to PDF screen. */
async function addImages(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  useUi.getState().clearNotice();
  useUi.getState().setScreen("images");
  await useImageBoard.getState().add(paths);
}

async function preview(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  await openPreviews(paths).catch((e) => useUi.getState().showNotice(String(e)));
}

/** PDFs and Markdown get tabs, images go to images to PDF, everything else to the preview window. */
export async function openFiles(paths: string[]): Promise<void> {
  const images = paths.filter(isImage);
  await preview(paths.filter(isPreviewOnly));
  await useDocuments.getState().openPaths(paths.filter((p) => !isImage(p) && !isPreviewOnly(p) && !isMarkdown(p)));
  await useMarkdown.getState().openPaths(paths.filter(isMarkdown));
  await addImages(images);
}

/** Shows the system file dialog and opens what the user picks. */
export const pickAndOpen = (): Promise<void> => pick(openFiles, ALL);

/** The Preview app: every file gets a small window of its own. */
export const pickAndPreview = (): Promise<void> => pick(preview, ALL, WORD, SLIDES, TABLES, TEXT, PDF, IMAGES);

/** The Markdown app's own "Open": text files can be edited there too. */
export const pickMarkdown = (): Promise<void> => pick((paths) => useMarkdown.getState().openPaths(paths), MARKDOWN);

/** Launcher tile and "Add images". */
export const startImages = (): Promise<void> => pick(addImages, IMAGES);

/** Closes images to PDF. The image files are not touched. */
export function closeImages(): void {
  useImageBoard.getState().clear();
  const { screen, setScreen } = useUi.getState();
  if (screen === "images") setScreen(activeDocument() ? "workspace" : "home");
}

/** Closes the Settings tab and goes back to where it was opened. */
export function closeSettings(): void {
  const { screen, back, setScreen } = useUi.getState();
  useUi.setState({ settingsOpen: false });
  if (screen !== "settings") return;
  const there =
    back === "workspace"
      ? activeDocument() !== null
      : back === "markdown"
        ? activeMarkdown() !== null
        : back !== "images" || useImageBoard.getState().images.length > 0;
  setScreen(there ? back : "home");
}

/** Picks files and adds them to a document's merge board. */
export const pickAndAppend = (docId: string): Promise<void> =>
  pick((paths) => useDocuments.getState().appendPaths(docId, paths));

/** Launcher tile: pick files, then open them in a tool. Merge puts them all on one board. */
export const startTool = (tool: Tool): Promise<void> =>
  pick(async (paths) => {
    const { openPaths, appendPaths } = useDocuments.getState();
    if (tool === "merge" && paths.length > 1) {
      await openPaths(paths.slice(0, 1));
      const first = activeDocument();
      if (first && first.path === paths[0]) await appendPaths(first.docId, paths.slice(1));
      else await openPaths(paths.slice(1)); // the first one failed; show the rest as tabs
    } else {
      await openPaths(paths);
    }
    const opened = activeDocument();
    if (opened && paths.includes(opened.path)) useUi.getState().setTool(tool);
  });

/** Opens one file in a tool, from a finished job. */
export async function openInTool(path: string, tool: Tool): Promise<void> {
  await useDocuments.getState().openPaths([path]);
  if (activeDocument()?.path === path) useUi.getState().setTool(tool);
}

/** Closes a tab, asking first if its board has changes that were never saved. */
export async function closeTab(docId: string): Promise<void> {
  const doc = useDocuments.getState().docs.find((d) => d.docId === docId);
  if (!doc) return;
  if (IN_TAURI && hasUnsavedWork(docId)) {
    const discard = await ask("The page changes in this tab were not saved as a file. The original PDF is not affected.", {
      title: `Close ${doc.name}?`,
      kind: "warning",
      okLabel: "Close without saving",
      cancelLabel: "Keep open",
    }).catch(() => true);
    if (!discard) return;
  }
  useDocuments.getState().close(docId);
}

/** Opens dropped files, or adds them to the board when one is on screen. */
export function useFileDrop(): void {
  useEffect(() => {
    if (!IN_TAURI) return;
    const { setDragging } = useUi.getState();
    const unlisten = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === "enter") setDragging(payload.paths.length > 0);
      else if (payload.type === "leave") setDragging(false);
      else if (payload.type === "drop") {
        setDragging(false);
        const { creating, setCreating } = useSign.getState();
        if (creating) {
          // The New signature window is open. It takes a picture and nothing else.
          const picture = payload.paths.find((p) => /\.(png|jpe?g)$/i.test(p));
          if (picture) setCreating({ mode: "import", file: picture });
          return;
        }
        const { appendPaths } = useDocuments.getState();
        const { screen, tool } = useUi.getState();
        const doc = activeDocument();
        void (screen === "workspace" && tool === "merge" && doc ? appendPaths(doc.docId, payload.paths) : openFiles(payload.paths));
      }
    });
    return () => {
      unlisten.then((stop) => stop()).catch(() => {});
    };
  }, []);
}

/** Opens files from Explorer and Finder: the ones the app was started with, and later ones. */
export function useOpenWith(): void {
  useEffect(() => {
    if (!IN_TAURI) return;
    const take = () =>
      takeOpenedFiles()
        .then((paths) => (paths.length > 0 ? openFiles(paths) : undefined))
        .catch(() => {});
    // Listen first, so that nothing falls in between. The last tabs come before a new file.
    const unlisten = listen("files-opened", () => startSession().then(take));
    void unlisten.then(startSession).then(take);
    return () => {
      unlisten.then((stop) => stop()).catch(() => {});
    };
  }, []);
}

/** Asks about unsaved documents before the window closes. Only listens while there are some. */
export function useCloseGuard(): void {
  const dirty = useMarkdown((s) => s.docs.some(isDirty));
  useEffect(() => {
    if (!IN_TAURI || !dirty) return;
    const frame = getCurrentWindow();
    let asking = false;
    const unlisten = frame.onCloseRequested(async (event) => {
      event.preventDefault();
      if (asking) return;
      asking = true;
      const close = await settleMarkdown().catch(() => true);
      asking = false;
      if (close) await frame.destroy();
    });
    return () => {
      unlisten.then((stop) => stop()).catch(() => {});
    };
  }, [dirty]);
}

/** Looks whether open files are still on disk: after a tab change, and when the window comes to the front. */
export function useMissingFiles(): void {
  const activeId = useDocuments((s) => s.activeId);
  useEffect(() => {
    if (!IN_TAURI) return;
    const { checkGone } = useDocuments.getState();
    const check = () => {
      void checkGone();
      void useMarkdown.getState().checkDisk();
    };
    check();
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, [activeId]);
}
