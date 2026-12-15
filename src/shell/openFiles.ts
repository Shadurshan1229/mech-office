import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { ask, open, type DialogFilter } from "@tauri-apps/plugin-dialog";
import { takeOpenedFiles } from "../lib/engine";
import { stepZoom } from "../lib/zoom";
import { hasUnsavedWork, useBoards } from "../store/boards";
import { activeDocument, useDocuments } from "../store/documents";
import { isImage, useImageBoard } from "../store/imageBoard";
import { saveBoard } from "../store/saveActions";
import { useSign } from "../store/sign";
import { useUi, type Tool } from "../store/ui";
import { IMAGE_EXTENSIONS, IN_TAURI, IS_MAC } from "./platform";

const PDF: DialogFilter = { name: "PDF", extensions: ["pdf"] };
const IMAGES: DialogFilter = { name: "Images", extensions: IMAGE_EXTENSIONS };
const BOTH: DialogFilter = { name: "PDFs and images", extensions: ["pdf", ...IMAGE_EXTENSIONS] };

let picking = false;

async function pick(use: (paths: string[]) => Promise<void>, filter = PDF): Promise<void> {
  if (!IN_TAURI || picking) return;
  picking = true;
  try {
    const picked = await open({ multiple: true, filters: [filter] });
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

/** PDFs get tabs, images go to images to PDF. */
async function openFiles(paths: string[]): Promise<void> {
  const images = paths.filter(isImage);
  await useDocuments.getState().openPaths(paths.filter((p) => !isImage(p)));
  await addImages(images);
}

/** Shows the system file dialog and opens what the user picks. */
export const pickAndOpen = (): Promise<void> => pick(openFiles, BOTH);

/** Launcher tile and "Add images". */
export const startImages = (): Promise<void> => pick(addImages, IMAGES);

/** Closes images to PDF. The image files are not touched. */
export function closeImages(): void {
  useImageBoard.getState().clear();
  const { screen, setScreen } = useUi.getState();
  if (screen === "images") setScreen(activeDocument() ? "workspace" : "launcher");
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
    // Listen first, so that nothing falls in between.
    const unlisten = listen("files-opened", take);
    void unlisten.then(take);
    return () => {
      unlisten.then((stop) => stop()).catch(() => {});
    };
  }, []);
}

const isTyping = (e: KeyboardEvent) => e.target instanceof HTMLInputElement;

/** Ctrl/Cmd + O opens, S saves the board as, Z and Y undo and redo. Plus, minus and 0 zoom the pages. */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(IS_MAC ? e.metaKey : e.ctrlKey) || e.altKey || useSign.getState().creating) return;
      if (e.key.toLowerCase() === "o" && !e.shiftKey) {
        e.preventDefault();
        if (!e.repeat) void pickAndOpen();
        return;
      }
      if (useUi.getState().screen !== "workspace") return;
      const { setZoom } = useDocuments.getState();
      const { tool } = useUi.getState();
      const doc = activeDocument();
      if (!doc) return;
      if (tool === "merge") {
        const key = e.key.toLowerCase();
        if (key === "s" && !e.repeat) {
          e.preventDefault();
          void saveBoard(doc.docId, true);
        } else if ((key === "z" || key === "y") && !isTyping(e)) {
          e.preventDefault();
          const { undo, redo } = useBoards.getState();
          (key === "y" || e.shiftKey ? redo : undo)(doc.docId);
        }
      }
      if (tool !== "pages" && tool !== "compress" && tool !== "sign") return;
      const zoom = doc.zoom ?? 1;
      const next =
        e.key === "+" || e.key === "=" ? stepZoom(zoom, 1) : e.key === "-" ? stepZoom(zoom, -1) : e.key === "0" ? 1 : null;
      if (next === null) return;
      e.preventDefault();
      setZoom(doc.docId, next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
