import { z } from "zod";

/**
 * Settings, per docs/spec/DATA_MODELS.md. Stored at the top level of settings.json
 * (app data dir) by tauri-plugin-store.
 *
 * Each field carries its own default and `.catch()`, so one bad field falls back to its
 * default without wiping the rest. A missing or unreadable file yields all defaults.
 */
export const ThemePref = z.enum(["light", "dark", "system"]);
export type ThemePref = z.infer<typeof ThemePref>;

export const SettingsSchema = z.object({
  theme: ThemePref.default("system").catch("system"),
  density: z.enum(["comfortable", "compact"]).default("comfortable").catch("comfortable"),
  saveLocation: z
    .union([z.literal("next-to-original"), z.literal("ask"), z.string().min(1)])
    .default("next-to-original")
    .catch("next-to-original"),
  nameSuffix: z.string().default(" - {tool}").catch(" - {tool}"),
  reopenLastFiles: z.boolean().default(true).catch(true),
  compressPreset: z.enum(["light", "balanced", "strong"]).default("balanced").catch("balanced"),
  /** Where PDFs and images from Explorer or Finder open. Read by the Rust side (windows.rs). */
  openFilesIn: z.enum(["preview", "office"]).default("preview").catch("preview"),
  checkForUpdates: z.boolean().default(true).catch(true),
  /** Also offer versions that are still being tested (ADR-020). */
  testVersions: z.boolean().default(false).catch(false),
  recentLimit: z.number().int().min(1).max(100).default(20).catch(20),
});

export type Settings = z.infer<typeof SettingsSchema>;
export type SettingsKey = keyof Settings;

export const SETTINGS_KEYS = Object.keys(SettingsSchema.shape) as SettingsKey[];
export const DEFAULT_SETTINGS: Settings = SettingsSchema.parse({});

/** Parse whatever was on disk. Unknown keys are dropped. */
export function parseSettings(raw: unknown): Settings {
  const input = raw !== null && typeof raw === "object" ? raw : {};
  return SettingsSchema.parse(input);
}

/** RecentFile, per DATA_MODELS.md. Stored in settings.json under `recent`. */
export const RecentFileSchema = z.object({
  path: z.string().min(1),
  name: z.string().min(1),
  sizeBytes: z.number().nonnegative(),
  pageCount: z.number().int().nonnegative(),
  openedAt: z.string(),
});
export type RecentFile = z.infer<typeof RecentFileSchema>;

/** Keeps the entries that are valid and drops the rest. */
export function parseRecent(raw: unknown): RecentFile[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const parsed = RecentFileSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}
