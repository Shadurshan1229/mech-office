import { create } from "zustand";
import {
  DEFAULT_SETTINGS,
  SETTINGS_KEYS,
  parseSettings,
  type Settings,
  type SettingsKey,
} from "../types/settings";
import { readRawSettings, writeAllSettings, writeSetting } from "../lib/settingsFile";

type SettingsState = {
  settings: Settings;
  loaded: boolean;
  /** Last persistence error, human readable. Cleared on the next successful write. */
  error: string | null;
  load: () => Promise<void>;
  update: <K extends SettingsKey>(key: K, value: Settings[K]) => Promise<void>;
  clearError: () => void;
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const useSettings = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,
  error: null,

  load: async () => {
    try {
      const raw = await readRawSettings();
      const settings = parseSettings(raw);
      set({ settings, loaded: true });
      // Missing file, missing keys or invalid values: rewrite with the validated result.
      const needsRewrite =
        raw === null || SETTINGS_KEYS.some((k) => JSON.stringify(raw[k]) !== JSON.stringify(settings[k]));
      if (needsRewrite) await writeAllSettings(settings);
    } catch (e) {
      set({ settings: DEFAULT_SETTINGS, loaded: true, error: `Could not read settings: ${message(e)}` });
    }
  },

  // Zustand first, then persist; revert and surface the error if the write fails.
  update: async (key, value) => {
    const previous = get().settings[key];
    set((s) => ({ settings: { ...s.settings, [key]: value } }));
    try {
      await writeSetting(key, value);
      set({ error: null });
    } catch (e) {
      set((s) => ({ settings: { ...s.settings, [key]: previous }, error: `Could not save setting: ${message(e)}` }));
    }
  },

  clearError: () => set({ error: null }),
}));
