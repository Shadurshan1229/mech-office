import { useEffect } from "react";
import { isTyping } from "../lib/keys";
import { stepZoom } from "../lib/zoom";
import { useBoards } from "../store/boards";
import { activeDocument, useDocuments } from "../store/documents";
import { activeMarkdown, showMarkdown, useMarkdown } from "../store/markdown";
import { activeOffice, showOffice, useOffice } from "../store/office";
import { saveBoard } from "../store/saveActions";
import { useSign } from "../store/sign";
import { useUi } from "../store/ui";
import { closeImages, closeSettings, closeTab, pickAndOpen, pickAndPreview } from "./openFiles";
import { IS_MAC } from "./platform";

/** Closes the tab in front. False on the home screen, which has none. */
function closeFront(): boolean {
  const { screen } = useUi.getState();
  const doc = activeDocument();
  if (screen === "settings") closeSettings();
  else if (screen === "images") closeImages();
  else if (screen === "workspace" && doc) void closeTab(doc.docId);
  else if (screen === "markdown") void useMarkdown.getState().close(activeMarkdown()?.id ?? "");
  else if (screen === "office") void useOffice.getState().close(activeOffice()?.id ?? "");
  else return false;
  return true;
}

function nextTab(step: 1 | -1): void {
  const { docs, activeId, activate } = useDocuments.getState();
  const markdown = useMarkdown.getState();
  const office = useOffice.getState();
  const { screen } = useUi.getState();
  const tabs = [
    ...docs.filter((d) => !d.hidden).map((d) => ({ front: screen === "workspace" && d.docId === activeId, show: () => activate(d.docId) })),
    ...markdown.docs.map((d) => ({ front: screen === "markdown" && d.id === markdown.activeId, show: () => markdown.activate(d.id) })),
    ...office.docs.map((d) => ({ front: screen === "office" && d.id === office.activeId, show: () => office.activate(d.id) })),
  ];
  const at = tabs.findIndex((t) => t.front);
  if (at !== -1) return tabs[(at + step + tabs.length) % tabs.length]!.show();
  // From another screen, the first step goes back to the last document.
  if (activeDocument()) activate(activeId!);
  else tabs[0]?.show();
}

/** Shortcuts for the whole app. Returns false if the key does nothing here. */
function appKey(e: KeyboardEvent): boolean {
  const key = e.key.toLowerCase();
  if (e.shiftKey) return false;
  if (key === "o") {
    if (!e.repeat) void pickAndOpen();
  } else if (key === ",") useUi.getState().setScreen("settings");
  else if (key === "1") useUi.getState().setScreen("home");
  else if (key === "2") useUi.getState().setScreen("launcher");
  else if (key === "3") {
    if (!e.repeat) void pickAndPreview();
  } else if (key === "4") showMarkdown();
  else if (key === "5") showOffice("write");
  else if (key === "6") showOffice("grid");
  else if (key === "7") showOffice("deck");
  else if (key === "w") return e.repeat || closeFront();
  else return false;
  return true;
}

/** Shortcuts for the document in front. */
function documentKey(e: KeyboardEvent): boolean {
  const { screen, tool } = useUi.getState();
  const doc = activeDocument();
  if (screen !== "workspace" || !doc) return false;
  const key = e.key.toLowerCase();
  if (tool === "merge") {
    if (key === "s" && !e.repeat) {
      void saveBoard(doc.docId, true);
      return true;
    }
    if ((key === "z" || key === "y") && !isTyping(e)) {
      const { undo, redo } = useBoards.getState();
      (key === "y" || e.shiftKey ? redo : undo)(doc.docId);
      return true;
    }
  }
  if (tool !== "pages" && tool !== "compress" && tool !== "sign") return false;
  const zoom = doc.zoom ?? 1;
  const next = key === "+" || key === "=" ? stepZoom(zoom, 1) : key === "-" ? stepZoom(zoom, -1) : key === "0" ? 1 : null;
  if (next === null) return false;
  useDocuments.getState().setZoom(doc.docId, next);
  return true;
}

/** Shortcuts with Ctrl, or Cmd on macOS. They are listed in Settings > Shortcuts. */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || useSign.getState().creating) return;
      // Switching tabs is Ctrl + Tab on macOS too: Cmd + Tab switches apps.
      if (e.key === "Tab" && e.ctrlKey) {
        nextTab(e.shiftKey ? -1 : 1);
        e.preventDefault();
        return;
      }
      if (!(IS_MAC ? e.metaKey : e.ctrlKey)) return;
      if (appKey(e) || documentKey(e)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
