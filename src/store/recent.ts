import { create } from "zustand";
import { filesExist } from "../lib/engine";
import { persistenceAvailable, readRecent, writeRecent } from "../lib/settingsFile";
import { parseRecent, type RecentFile } from "../types/settings";
import { useSettings } from "./settings";
import { useUi } from "./ui";

type RecentState = {
  files: RecentFile[];
  /** Paths that were gone at the last check. Shown greyed as "Missing". */
  missing: ReadonlySet<string>;
  load: () => Promise<void>;
  checkMissing: () => Promise<void>;
  add: (file: RecentFile) => Promise<void>;
  remove: (path: string) => Promise<void>;
  clear: () => Promise<void>;
  /** Drops the oldest files when the limit gets lower. */
  trim: (limit: number) => Promise<void>;
};

export const useRecent = create<RecentState>((set, get) => {
  /** Zustand first, then disk; revert and show the error if the write fails. */
  const commit = async (files: RecentFile[]) => {
    const previous = get().files;
    set({ files });
    try {
      await writeRecent(files);
    } catch (e) {
      set({ files: previous });
      const reason = e instanceof Error ? e.message : String(e);
      useUi.getState().showNotice(`Could not save the recent list: ${reason}`);
    }
  };

  return {
    files: [],
    missing: new Set(),

    load: async () => {
      try {
        set({ files: parseRecent(await readRecent()) });
      } catch {
        // An unreadable list is the same as an empty one. The settings store reports file errors.
      }
      await get().checkMissing();
    },

    checkMissing: async () => {
      const { files } = get();
      if (!persistenceAvailable() || files.length === 0) return;
      try {
        const exists = await filesExist(files.map((f) => f.path));
        set({ missing: new Set(files.filter((_, i) => !exists[i]).map((f) => f.path)) });
      } catch {
        /* keep the last known state */
      }
    },

    add: async (file) => {
      const limit = useSettings.getState().settings.recentLimit;
      const missing = new Set(get().missing);
      missing.delete(file.path);
      set({ missing });
      await commit([file, ...get().files.filter((f) => f.path !== file.path)].slice(0, limit));
    },

    remove: (path) => commit(get().files.filter((f) => f.path !== path)),
    clear: () => commit([]),
    trim: async (limit) => {
      if (get().files.length > limit) await commit(get().files.slice(0, limit));
    },
  };
});
