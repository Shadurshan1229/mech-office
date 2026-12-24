import { isTauri } from "@tauri-apps/api/core";
import type { Store } from "@tauri-apps/plugin-store";
import type { Session } from "../types/session";
import type { Draft } from "../types/drafts";
import type { OfficeTab } from "../types/office";
import { SETTINGS_KEYS, type RecentFile, type Settings, type SettingsKey } from "../types/settings";

/**
 * Thin wrapper over tauri-plugin-store for settings.json in the app data dir.
 * Outside Tauri (plain `vite` in a browser) it keeps nothing and reads nothing.
 */
const FILE = "settings.json";
let storePromise: Promise<Store> | null = null;

function getStore(): Promise<Store> {
  if (!storePromise) {
    storePromise = import("@tauri-apps/plugin-store").then(({ load }) =>
      load(FILE, { autoSave: false, defaults: {} }),
    );
  }
  return storePromise;
}

export const persistenceAvailable = (): boolean => isTauri();

/** Returns the raw settings object from disk, or null if there is nothing to read. */
export async function readRawSettings(): Promise<Record<string, unknown> | null> {
  if (!persistenceAvailable()) return null;
  const store = await getStore();
  const entries = await store.entries<unknown>();
  if (entries.length === 0) return null;
  const raw: Record<string, unknown> = {};
  for (const [k, v] of entries) {
    if ((SETTINGS_KEYS as string[]).includes(k)) raw[k] = v;
  }
  return raw;
}

export async function writeAllSettings(settings: Settings): Promise<void> {
  if (!persistenceAvailable()) return;
  const store = await getStore();
  for (const key of SETTINGS_KEYS) await store.set(key, settings[key]);
  await store.save();
}

export async function writeSetting<K extends SettingsKey>(key: K, value: Settings[K]): Promise<void> {
  if (!persistenceAvailable()) return;
  const store = await getStore();
  await store.set(key, value);
  await store.save();
}

const RECENT_KEY = "recent";

export async function readRecent(): Promise<unknown> {
  if (!persistenceAvailable()) return null;
  return (await getStore()).get(RECENT_KEY);
}

export async function writeRecent(files: RecentFile[]): Promise<void> {
  if (!persistenceAvailable()) return;
  const store = await getStore();
  await store.set(RECENT_KEY, files);
  await store.save();
}

const SESSION_KEY = "session";

export async function readSession(): Promise<unknown> {
  if (!persistenceAvailable()) return null;
  return (await getStore()).get(SESSION_KEY);
}

export async function writeSession(session: Session): Promise<void> {
  if (!persistenceAvailable()) return;
  const store = await getStore();
  await store.set(SESSION_KEY, session);
  await store.save();
}

/** A file of its own: drafts are written often and can be long. */
let draftsPromise: Promise<Store> | null = null;
const draftsStore = () =>
  (draftsPromise ??= import("@tauri-apps/plugin-store").then(({ load }) => load("drafts.json", { autoSave: false, defaults: {} })));

export async function readDrafts(): Promise<unknown> {
  if (!persistenceAvailable()) return null;
  return (await draftsStore()).get("drafts");
}

export async function writeDrafts(drafts: Draft[]): Promise<void> {
  if (!persistenceAvailable()) return;
  const store = await draftsStore();
  await store.set("drafts", drafts);
  await store.save();
}

export async function readOfficeTabs(): Promise<unknown> {
  if (!persistenceAvailable()) return null;
  return (await draftsStore()).get("office");
}

export async function writeOfficeTabs(tabs: OfficeTab[]): Promise<void> {
  if (!persistenceAvailable()) return;
  const store = await draftsStore();
  await store.set("office", tabs);
  await store.save();
}
