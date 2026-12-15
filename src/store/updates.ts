import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ask } from "@tauri-apps/plugin-dialog";
import { IN_TAURI } from "../shell/platform";
import { hasUnsavedWork } from "./boards";
import { useDocuments } from "./documents";
import { useJob } from "./job";
import { startSession } from "./session";
import { useSettings } from "./settings";
import { useSign } from "./sign";
import { useUi } from "./ui";

type UpdatesState = {
  status: "idle" | "checking" | "latest" | "available" | "installing";
  /** The newer version, when there is one. */
  version: string | null;
  /** 0 to 1 while downloading. Null when the size is not known. */
  progress: number | null;
  /** "Later" was clicked: the bar stays away until the next start. */
  hidden: boolean;
  /** Quiet checks keep a failure to themselves, such as no internet at start. */
  check: (quiet?: boolean) => Promise<void>;
  install: () => Promise<void>;
  later: () => void;
};

const message = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : String(e));

/** True when nothing would be lost, or the user accepts that it is. */
async function mayRestart(): Promise<boolean> {
  const placements = useSign.getState().placements;
  const unsaved = useDocuments.getState().docs.filter((d) => hasUnsavedWork(d.docId) || placements[d.docId]?.length);
  if (unsaved.length === 0) return true;
  return ask(`Not saved as a file yet: ${unsaved.map((d) => d.name).join(", ")}. The original PDFs are not affected.`, {
    title: "Update without saving?",
    kind: "warning",
    okLabel: "Update without saving",
    cancelLabel: "Keep working",
  }).catch(() => false);
}

export const useUpdates = create<UpdatesState>((set, get) => ({
  status: "idle",
  version: null,
  progress: null,
  hidden: false,

  check: async (quiet = false) => {
    const { status } = get();
    if (!IN_TAURI || status === "checking" || status === "installing") return;
    set({ status: "checking" });
    try {
      const version = await invoke<string | null>("check_update");
      set({ status: version ? "available" : "latest", version, hidden: false });
    } catch (e) {
      set({ status: "idle", version: null });
      if (!quiet) useUi.getState().showNotice(message(e));
    }
  },

  install: async () => {
    if (get().status !== "available") return;
    if (useJob.getState().job?.status === "running") {
      useUi.getState().showNotice("Wait until the current job is done, then update.");
      return;
    }
    if (!(await mayRestart())) return;
    set({ status: "installing", progress: null, hidden: false });
    const unlisten = await listen<number | null>("update-progress", ({ payload }) => set({ progress: payload })).catch(() => () => {});
    try {
      await invoke("install_update");
    } catch (e) {
      set({ status: "available", progress: null });
      useUi.getState().showNotice(message(e));
    } finally {
      unlisten();
    }
  },

  later: () => set({ hidden: true }),
}));

/** One look for a new version per start, unless it is switched off. Not in dev builds. */
export async function checkOnStart(): Promise<void> {
  if (import.meta.env.DEV) return;
  await startSession();
  if (useSettings.getState().settings.checkForUpdates) await useUpdates.getState().check(true);
}
