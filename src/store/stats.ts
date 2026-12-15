import { create } from "zustand";
import { readWeekStats, writeWeekStats } from "../lib/settingsFile";
import { emptyWeek, parseWeekStats, thisWeek, type WeekStats } from "../types/stats";

type StatsState = {
  week: WeekStats;
  load: () => Promise<void>;
  /** Counts finished work. `before` and `after` are only for compress. */
  record: (files: number, before?: number, after?: number) => Promise<void>;
};

/** What the app did this week. Stays on this machine, like everything else. */
export const useStats = create<StatsState>((set, get) => ({
  week: emptyWeek(),

  load: async () => {
    try {
      set({ week: thisWeek(parseWeekStats(await readWeekStats())) });
    } catch {
      // Unreadable: start counting again. The settings store reports file errors.
    }
  },

  record: async (files, before = 0, after = 0) => {
    const w = thisWeek(get().week);
    const week: WeekStats = {
      weekStart: w.weekStart,
      filesProcessed: w.filesProcessed + files,
      compressedBytes: w.compressedBytes + before,
      savedBytes: w.savedBytes + (before - after),
    };
    set({ week });
    try {
      await writeWeekStats(week);
    } catch {
      // Only a counter: not worth interrupting the user.
    }
  },
}));
