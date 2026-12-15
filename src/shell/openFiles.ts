import { useEffect } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { stepZoom } from "../lib/zoom";
import { useDocuments } from "../store/documents";
import { useUi } from "../store/ui";
import { IN_TAURI, IS_MAC } from "./platform";

let picking = false;

/** Shows the system file dialog and opens what the user picks. */
export async function pickAndOpen(): Promise<void> {
  if (!IN_TAURI || picking) return;
  picking = true;
  try {
    const picked = await open({ multiple: true, filters: [{ name: "PDF", extensions: ["pdf"] }] });
    if (picked) await useDocuments.getState().openPaths(picked);
  } catch (e) {
    useUi.getState().showNotice(`The file dialog could not open: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    picking = false;
  }
}

/** Opens files dropped anywhere on the window. */
export function useFileDrop(): void {
  useEffect(() => {
    if (!IN_TAURI) return;
    const { setDragging } = useUi.getState();
    const unlisten = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === "enter") setDragging(payload.paths.length > 0);
      else if (payload.type === "leave") setDragging(false);
      else if (payload.type === "drop") {
        setDragging(false);
        void useDocuments.getState().openPaths(payload.paths);
      }
    });
    return () => {
      unlisten.then((stop) => stop()).catch(() => {});
    };
  }, []);
}

/** Ctrl/Cmd + O opens. Ctrl/Cmd + plus, minus and 0 zoom the current document. */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(IS_MAC ? e.metaKey : e.ctrlKey) || e.altKey) return;
      if (e.key.toLowerCase() === "o" && !e.shiftKey) {
        e.preventDefault();
        if (!e.repeat) void pickAndOpen();
        return;
      }
      if (useUi.getState().screen !== "workspace") return;
      const { docs, activeId, setZoom } = useDocuments.getState();
      const doc = docs.find((d) => d.docId === activeId);
      if (!doc) return;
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
