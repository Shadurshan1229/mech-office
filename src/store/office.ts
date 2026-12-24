import { create } from "zustand";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { askToSave } from "../lib/ask";
import { toEngineError } from "../lib/engine";
import { fileName } from "../lib/format";
import { markdownStamps } from "../lib/markdownFile";
import { copyName, keepOfficeDrafts, savedExtension, sizeOfStamp, type OfficeApp, type SavedFile } from "../lib/officeFile";
import { persistenceAvailable, readOfficeTabs, writeOfficeTabs } from "../lib/settingsFile";
import { parseOfficeTabs, type OfficeTab } from "../types/office";
import { useJob } from "./job";
import { useRecent } from "./recent";
import { resolvePath } from "./saveActions";
import { useSettings } from "./settings";
import { useUi } from "./ui";

/** A document of Write, Grid or Deck (ADR-021). */
export type OfficeDoc = {
  id: string;
  app: OfficeApp;
  name: string;
  /** The file that was opened. It is never written to. */
  source: string | null;
  /** The file that this app made for it. Later saves update this one. */
  copy: string | null;
  /** Of `copy`. Changes whenever the file does. */
  stamp: string | null;
  /** Counts the changes. */
  version: number;
  /** The version that is in `copy`. */
  savedVersion: number;
  /** The version in the drafts folder. Null when there is none. */
  draftVersion: number | null;
  savedAt: Date | null;
  /** The editor exists. It starts when the tab is first shown, and stays until the tab closes. */
  live: boolean;
  /** For the status bar. */
  meta: string;
  right: string;
};

/** What a mounted editor can do for the store. `version` is taken before the content is. */
export type OfficeEditor = {
  /** Writes a new file, or updates one of ours if `expected` is its stamp. */
  save: (path: string, expected: string | null) => Promise<SavedFile>;
  draft: (id: string) => Promise<void>;
};

const editors = new Map<string, OfficeEditor>();

/** Called by an editor when it is ready. Returns what to do when it goes away. */
export function registerEditor(id: string, editor: OfficeEditor): () => void {
  editors.set(id, editor);
  return () => {
    if (editors.get(id) === editor) editors.delete(id);
  };
}

type OfficeState = {
  docs: OfficeDoc[];
  activeId: string | null;
  create: (app: OfficeApp) => void;
  openPaths: (app: OfficeApp, paths: string[]) => Promise<void>;
  activate: (id: string) => void;
  /** The user changed something. */
  changed: (id: string) => void;
  setFacts: (id: string, meta: string, right: string) => void;
  /** False if it was not saved. */
  save: (id: string, as?: boolean) => Promise<boolean>;
  /** Asks first when there are changes. False if the user kept it open. */
  close: (id: string) => Promise<boolean>;
};

export const isUnsaved = (doc: OfficeDoc): boolean => doc.version !== doc.savedVersion;
export const unsavedOffice = () => useOffice.getState().docs.filter(isUnsaved);

const notice = (text: string) => useUi.getState().showNotice(text);
const KIND: Record<OfficeApp, string> = { write: "Word document", grid: "Excel workbook", deck: "PowerPoint presentation" };

const remember = (path: string, sizeBytes: number) =>
  void useRecent.getState().add({ path, name: fileName(path), sizeBytes, pageCount: 0, openedAt: new Date().toISOString() });

export const useOffice = create<OfficeState>((set, get) => {
  const find = (id: string) => get().docs.find((d) => d.id === id);
  const patch = (id: string, change: Partial<OfficeDoc>) =>
    set((s) => ({ docs: s.docs.map((d) => (d.id === id ? { ...d, ...change } : d)) }));

  const freeName = (app: OfficeApp) => {
    const taken = new Set(get().docs.map((d) => d.name));
    for (let n = 1; ; n++) {
      const name = `Untitled${n === 1 ? "" : ` ${n}`}.${savedExtension(app, "")}`;
      if (!taken.has(name)) return name;
    }
  };

  const add = (app: OfficeApp, source: string | null): string => {
    const doc: OfficeDoc = {
      id: crypto.randomUUID(),
      app,
      name: source === null ? freeName(app) : fileName(source),
      source,
      copy: null,
      stamp: null,
      version: 0,
      savedVersion: 0,
      draftVersion: null,
      savedAt: null,
      live: false,
      meta: "",
      right: "",
    };
    // A new document that nobody wrote in makes room for a file.
    const front = find(get().activeId ?? "");
    const unused = source !== null && front?.app === app && !front.source && !front.copy && front.version === 0 ? front.id : null;
    set((s) => ({ docs: [...s.docs.filter((d) => d.id !== unused), doc] }));
    return doc.id;
  };

  /** Where a document goes that has no file of its own yet. */
  const newPlace = async (doc: OfficeDoc, as: boolean): Promise<string | null> => {
    const ending = savedExtension(doc.app, doc.name);
    const filter = { name: KIND[doc.app], extensions: [ending] };
    if (!as && doc.source) {
      const { nameSuffix } = useSettings.getState().settings;
      return resolvePath(doc.source, copyName(doc.app, doc.name, nameSuffix), false, filter);
    }
    try {
      const path = await saveDialog({ defaultPath: doc.copy ?? doc.source ?? doc.name, filters: [filter] });
      return path && !path.toLowerCase().endsWith(`.${ending}`) ? `${path}.${ending}` : path;
    } catch (e) {
      notice(`The save dialog could not open: ${toEngineError(e).message}`);
      return null;
    }
  };

  /** Saving twice at once would make two copies. */
  const saving = new Map<string, Promise<boolean>>();

  const save = async (id: string, as: boolean): Promise<boolean> => {
    const doc = find(id);
    const editor = editors.get(id);
    if (!doc || !editor) return false;
    const update = !as && doc.copy !== null;
    if (update && !isUnsaved(doc)) return true;
    const path = update ? doc.copy : await newPlace(doc, as);
    if (!path) return false;
    const done = (version: number, file: SavedFile) => {
      patch(id, { copy: file.path, name: fileName(file.path), stamp: file.stamp, savedVersion: version, draftVersion: null, savedAt: new Date() });
      remember(file.path, file.sizeBytes);
    };
    /** A new file is a job, so that a message says where it went. */
    const make = async (target: string) => {
      const version = find(id)?.version ?? 0;
      const result = await useJob.getState().run("copy", id, async (jobId) => {
        const started = performance.now();
        const file = await editor.save(target, null);
        done(version, file);
        return { jobId, outputPaths: [file.path], outputBytes: file.sizeBytes, durationMs: Math.round(performance.now() - started) };
      });
      if (!result) notice(`${doc.name} was not saved: ${useJob.getState().job?.error ?? "another job is still running"}`);
      return result !== null;
    };
    if (!update) return make(path);
    try {
      const version = find(id)?.version ?? 0;
      done(version, await editor.save(path, doc.stamp));
      return true;
    } catch (e) {
      const { code, message } = toEngineError(e);
      if (code === "file_changed") {
        // Both versions stay.
        const kept = await make(path);
        if (kept) notice(`Another program changed ${doc.name}. Your version was saved as ${find(id)?.name}.`);
        return kept;
      }
      notice(`${doc.name} was not saved: ${message}`);
      return false;
    }
  };

  return {
    docs: [],
    activeId: null,

    create: (app) => get().activate(add(app, null)),

    openPaths: async (app, paths) => {
      if (paths.length === 0) return;
      useUi.getState().clearNotice();
      const stamps = await markdownStamps(paths).catch(() => paths.map(() => null));
      const gone: string[] = [];
      for (const [i, path] of paths.entries()) {
        const stamp = stamps[i];
        const open = get().docs.find((d) => d.copy === path || (d.copy === null && d.source === path));
        if (open) get().activate(open.id);
        else if (!stamp) gone.push(`${fileName(path)}: This file could not be found. It may have been moved or deleted.`);
        else {
          get().activate(add(app, path));
          remember(path, sizeOfStamp(stamp));
        }
      }
      if (gone.length === 0) return;
      void useRecent.getState().checkMissing();
      notice(gone.join("\n"));
    },

    activate: (id) => {
      patch(id, { live: true });
      set({ activeId: id });
      useUi.getState().setScreen("office");
    },

    changed: (id) => patch(id, { version: (find(id)?.version ?? 0) + 1 }),

    setFacts: (id, meta, right) => {
      const doc = find(id);
      if (doc && (doc.meta !== meta || doc.right !== right)) patch(id, { meta, right });
    },

    save: (id, as = false) => {
      const running = saving.get(id);
      if (running) return running;
      const job = save(id, as).finally(() => saving.delete(id));
      saving.set(id, job);
      return job;
    },

    close: async (id) => {
      const doc = find(id);
      if (!doc) return true;
      if (isUnsaved(doc) && persistenceAvailable()) {
        const text = doc.copy ? "This document has changes that are not saved." : "The changes were not saved as a file yet. The file you opened is not affected.";
        const answer = await askToSave(`Close ${doc.name}?`, text);
        // A tab from the last session has no editor yet, and needs one to save.
        if (answer === "save" && !editors.has(id)) {
          get().activate(id);
          return false;
        }
        if (answer === "cancel" || (answer === "save" && !(await get().save(id)))) return false;
      }
      const { docs, activeId } = get();
      const at = docs.findIndex((d) => d.id === id);
      const rest = docs.filter((d) => d.id !== id);
      const next = activeId === id ? (rest[Math.min(at, rest.length - 1)]?.id ?? null) : activeId;
      set({ docs: rest, activeId: next });
      if (activeId === id && useUi.getState().screen === "office") {
        if (next) get().activate(next);
        else useUi.getState().setScreen("home");
      }
      return true;
    },
  };
});

export const activeOffice = (): OfficeDoc | null => {
  const { docs, activeId } = useOffice.getState();
  return docs.find((d) => d.id === activeId) ?? null;
};

/** Home tile: goes on with the open documents of this app, or starts a new one. */
export function showOffice(app: OfficeApp): void {
  const { docs, activate, create: start } = useOffice.getState();
  const front = activeOffice();
  const doc = front?.app === app ? front : docs.findLast((d) => d.app === app);
  if (doc) activate(doc.id);
  else start(app);
}

let drafting: Promise<void> = Promise.resolve();

/** Puts unsaved work into the drafts folder now, before an update restarts the app. */
export function keepOfficeWork(): Promise<void> {
  const write = async () => {
    for (const doc of unsavedOffice()) {
      const editor = editors.get(doc.id);
      if (!editor || doc.draftVersion === doc.version) continue;
      try {
        await editor.draft(doc.id);
        useOffice.setState((s) => ({ docs: s.docs.map((d) => (d.id === doc.id && isUnsaved(d) ? { ...d, draftVersion: doc.version } : d)) }));
      } catch {
        /* the next change tries again */
      }
    }
    await writeTabs();
  };
  return (drafting = drafting.then(write, write));
}

const tabs = (): OfficeTab[] => {
  const { docs, activeId } = useOffice.getState();
  const reopen = useSettings.getState().settings.reopenLastFiles;
  const front = useUi.getState().screen === "office" ? activeId : null;
  return docs.flatMap(({ id, app, name, source, copy, stamp, draftVersion }) => {
    const draft = draftVersion !== null;
    if (!draft && (!reopen || (source === null && copy === null))) return [];
    return [{ id, app, name, source, copy, stamp, draft, front: id === front }];
  });
};

let written = "";
let stopped = false;

async function writeTabs(): Promise<void> {
  const list = tabs();
  const text = JSON.stringify(list);
  if (text === written || stopped) return;
  try {
    await writeOfficeTabs(list);
    await keepOfficeDrafts(list.filter((t) => t.draft).map((t) => t.id));
    written = text;
  } catch {
    /* the next change tries again */
  }
}

/** Long documents take a moment to write, so drafts wait for a pause, but not for ever. */
const PAUSE_MS = 2000;
const LONGEST_MS = 20000;

function watch(): void {
  let timer: number | undefined;
  let tabTimer: number | undefined;
  let versions = "";
  /** When the oldest change happened that is in no draft. */
  let since: number | null = null;
  useOffice.subscribe(({ docs }) => {
    const now = docs.map((d) => `${d.id}${d.version}`).join();
    if (now !== versions) {
      versions = now;
      window.clearTimeout(timer);
      since ??= Date.now();
      const wait = Math.max(0, Math.min(PAUSE_MS, since + LONGEST_MS - Date.now()));
      timer = window.setTimeout(() => {
        since = null;
        void keepOfficeWork();
      }, wait);
    }
    window.clearTimeout(tabTimer);
    tabTimer = window.setTimeout(() => void (drafting = drafting.then(writeTabs, writeTabs)), 500);
  });
  useUi.subscribe(() => {
    window.clearTimeout(tabTimer);
    tabTimer = window.setTimeout(() => void (drafting = drafting.then(writeTabs, writeTabs)), 500);
  });
}

/** Everything was saved, or may be lost: the app closes. */
export async function finishOffice(): Promise<void> {
  await drafting.catch(() => {});
  useOffice.setState((s) => ({ docs: s.docs.map((d) => ({ ...d, savedVersion: d.version, draftVersion: null })) }));
  await writeTabs();
  stopped = true;
}

/** Brings back the tabs of the last session. Their editors start when they are shown. */
export async function restoreOffice(): Promise<void> {
  const all = parseOfficeTabs(await readOfficeTabs().catch(() => null));
  const reopen = useSettings.getState().settings.reopenLastFiles;
  const wanted = all.filter((t) => t.draft || reopen);
  const paths = wanted.map((t) => t.copy ?? t.source ?? "");
  const stamps = await markdownStamps(paths).catch(() => paths.map(() => null));
  const restored = wanted.flatMap(({ front: _, draft, ...tab }, i): OfficeDoc[] => {
    // Without the file and without a draft there is nothing to show.
    if (!draft && !stamps[i]) return [];
    return [{ ...tab, version: draft ? 1 : 0, savedVersion: 0, draftVersion: draft ? 1 : null, savedAt: null, live: false, meta: "", right: "",
      // Without a draft, what is in the file now is what the editor shows.
      stamp: draft ? tab.stamp : tab.copy ? stamps[i]! : null }];
  });
  useOffice.setState((s) => ({ docs: [...restored, ...s.docs] }));
  const front = wanted.find((t) => t.front)?.id;
  if (front && restored.some((d) => d.id === front) && useUi.getState().screen === "home") useOffice.getState().activate(front);
  watch();
}
