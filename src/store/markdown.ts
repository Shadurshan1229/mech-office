import { create } from "zustand";
import { message, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { toEngineError } from "../lib/engine";
import { fileName } from "../lib/format";
import { markdownStamps, openMarkdown, saveMarkdown } from "../lib/markdownFile";
import { persistenceAvailable, readDrafts, writeDrafts } from "../lib/settingsFile";
import { parseDrafts, type Draft } from "../types/drafts";
import { useRecent } from "./recent";
import { useUi } from "./ui";

export type MarkdownDoc = {
  id: string;
  /** Null until it is saved for the first time. */
  path: string | null;
  name: string;
  /** Lines end with \n here, whatever the file uses. */
  text: string;
  /** The text that is in the file. */
  saved: string;
  stamp: string | null;
  /** The file uses Windows line ends, and keeps them. */
  crlf: boolean;
  /** Another program changed the file while there are changes here too. */
  conflict: boolean;
  /** Counts up when the text was replaced from outside, so the editor starts again with it. */
  loads: number;
};

export type MarkdownView = "write" | "both" | "read";

type MarkdownState = {
  docs: MarkdownDoc[];
  activeId: string | null;
  view: MarkdownView;
  setView: (view: MarkdownView) => void;
  /** A new document in front. */
  create: (text?: string, name?: string) => void;
  /** `quiet` is for the last session: nothing comes to the front, and missing files are no error. */
  openPaths: (paths: string[], quiet?: boolean) => Promise<void>;
  activate: (id: string) => void;
  setText: (id: string, text: string) => void;
  /** False if it was not saved. */
  save: (id: string, as?: boolean) => Promise<boolean>;
  /** Asks first when there are changes. False if the user kept it open. */
  close: (id: string) => Promise<boolean>;
  /** Takes the text from the file. Changes made here are lost. */
  reload: (id: string) => Promise<void>;
  /** Stays with the text here. The next save replaces the file. */
  keepMine: (id: string) => Promise<void>;
  /** Looks for files that other programs changed. */
  checkDisk: () => Promise<void>;
};

export const isDirty = (doc: MarkdownDoc): boolean => doc.text !== doc.saved;
const dirtyDocs = () => useMarkdown.getState().docs.filter(isDirty);

const unify = (text: string) => text.replace(/\r\n?/g, "\n");
const notice = (text: string) => useUi.getState().showNotice(text);

async function remember(doc: MarkdownDoc): Promise<void> {
  if (!doc.path) return;
  const sizeBytes = new TextEncoder().encode(doc.text).length;
  await useRecent.getState().add({ path: doc.path, name: doc.name, sizeBytes, pageCount: 0, openedAt: new Date().toISOString() });
}

/** "Save", "Don't save" or keep it open. */
async function askToSave(title: string, text: string): Promise<"save" | "discard" | "cancel"> {
  const buttons = { yes: "Save", no: "Don't save", cancel: "Cancel" };
  const answer = await message(text, { title, kind: "warning", buttons }).catch(() => "Cancel");
  return answer === "Save" || answer === "Yes" ? "save" : answer === "Don't save" || answer === "No" ? "discard" : "cancel";
}

export const useMarkdown = create<MarkdownState>((set, get) => {
  const find = (id: string) => get().docs.find((d) => d.id === id);
  const patch = (id: string, change: Partial<MarkdownDoc>) =>
    set((s) => ({ docs: s.docs.map((d) => (d.id === id ? { ...d, ...change } : d)) }));

  const freeName = () => {
    const taken = new Set(get().docs.map((d) => d.name));
    for (let n = 1; ; n++) {
      const name = n === 1 ? "Untitled.md" : `Untitled ${n}.md`;
      if (!taken.has(name)) return name;
    }
  };

  const add = (doc: Partial<MarkdownDoc>): MarkdownDoc => {
    const added: MarkdownDoc = {
      id: crypto.randomUUID(),
      path: null,
      name: freeName(),
      text: "",
      saved: "",
      stamp: null,
      crlf: false,
      conflict: false,
      loads: 0,
      ...doc,
    };
    // A new document that nobody wrote in makes room.
    const front = find(get().activeId ?? "");
    const unused = front && !front.path && front.text === "" ? front.id : null;
    set((s) => ({ docs: [...s.docs.filter((d) => d.id !== unused), added] }));
    return added;
  };

  const read = async (path: string) => {
    const { text, stamp } = await openMarkdown(path);
    return { text: unify(text), stamp, crlf: text.includes("\r\n") };
  };

  return {
    docs: [],
    activeId: null,
    view: "both",
    setView: (view) => set({ view }),

    create: (text = "", name) => {
      const doc = add(name ? { text, name } : { text });
      get().activate(doc.id);
    },

    openPaths: async (paths, quiet = false) => {
      if (!quiet && paths.length > 0) useUi.getState().clearNotice();
      const errors: string[] = [];
      for (const path of paths) {
        const open = get().docs.find((d) => d.path === path);
        if (open) {
          if (!quiet) get().activate(open.id);
          continue;
        }
        try {
          const { text, stamp, crlf } = await read(path);
          const doc = add({ path, name: fileName(path), text, saved: text, stamp, crlf });
          if (quiet) continue;
          get().activate(doc.id);
          void remember(doc);
        } catch (e) {
          errors.push(`${fileName(path)}: ${toEngineError(e).message}`);
        }
      }
      if (quiet || errors.length === 0) return;
      void useRecent.getState().checkMissing();
      notice(errors.join("\n"));
    },

    activate: (id) => {
      set({ activeId: id });
      useUi.getState().setScreen("markdown");
    },

    setText: (id, text) => {
      if (find(id)?.text !== text) patch(id, { text });
    },

    save: async (id, as = false) => {
      const doc = find(id);
      if (!doc) return false;
      let { path } = doc;
      const ask = as || path === null;
      if (ask) {
        try {
          path = await saveDialog({
            defaultPath: doc.path ?? doc.name,
            filters: [
              { name: "Markdown", extensions: ["md", "markdown", "mdx"] },
              { name: "Text", extensions: ["txt"] },
            ],
          });
        } catch (e) {
          notice(`The save dialog could not open: ${toEngineError(e).message}`);
        }
        if (!path) return false;
        if (!/\.(md|markdown|mdx|txt)$/i.test(path)) path += ".md";
      }
      const { text } = doc;
      const write = async (expected: string | null) => {
        const stamp = await saveMarkdown(path!, doc.crlf ? text.replace(/\n/g, "\r\n") : text, expected);
        // Typing can go on while the file is written.
        patch(id, { path, name: fileName(path!), saved: text, stamp, conflict: false });
        void remember({ ...doc, path, name: fileName(path!) });
        return true;
      };
      try {
        // The system's dialog has asked already when the name was taken.
        return await write(ask ? null : doc.stamp);
      } catch (e) {
        const { code, message: reason } = toEngineError(e);
        if (code !== "file_changed") {
          notice(`${doc.name} was not saved: ${reason}`);
          return false;
        }
        patch(id, { conflict: true });
        return false;
      }
    },

    close: async (id) => {
      const doc = find(id);
      if (!doc) return true;
      if (isDirty(doc) && persistenceAvailable()) {
        const answer = await askToSave(`Close ${doc.name}?`, "This document has changes that are not saved.");
        if (answer === "cancel" || (answer === "save" && !(await get().save(id)))) return false;
      }
      const { docs, activeId } = get();
      const at = docs.findIndex((d) => d.id === id);
      const rest = docs.filter((d) => d.id !== id);
      set({ docs: rest, activeId: activeId === id ? (rest[Math.min(at, rest.length - 1)]?.id ?? null) : activeId });
      if (rest.length === 0 && useUi.getState().screen === "markdown") useUi.getState().setScreen("home");
      return true;
    },

    reload: async (id) => {
      const doc = find(id);
      if (!doc?.path) return;
      try {
        const { text, stamp, crlf } = await read(doc.path);
        patch(id, { text, saved: text, stamp, crlf, conflict: false, loads: doc.loads + 1 });
      } catch (e) {
        notice(`${doc.name}: ${toEngineError(e).message}`);
      }
    },

    keepMine: async (id) => {
      const doc = find(id);
      if (!doc?.path) return;
      const [stamp] = await markdownStamps([doc.path]).catch(() => [null]);
      patch(id, { stamp: stamp ?? null, conflict: false });
    },

    checkDisk: async () => {
      const files = get().docs.filter((d) => d.path !== null && d.stamp !== null && !d.conflict);
      if (files.length === 0) return;
      const now = await markdownStamps(files.map((d) => d.path!)).catch(() => []);
      for (const [i, { id, stamp: known }] of files.entries()) {
        const stamp = now[i];
        const doc = find(id);
        // Saved in the meantime, or gone from disk: the text here is the only one left, so it stays.
        if (!doc || !stamp || doc.stamp !== known || stamp === known) continue;
        if (isDirty(doc)) patch(id, { conflict: true });
        else await get().reload(id);
      }
    },
  };
});

export const activeMarkdown = (): MarkdownDoc | null => {
  const { docs, activeId } = useMarkdown.getState();
  return docs.find((d) => d.id === activeId) ?? null;
};

/** Home tile: goes on with the open documents, or starts a new one. */
export function showMarkdown(): void {
  const { docs, activate, create } = useMarkdown.getState();
  const doc = activeMarkdown() ?? docs[0];
  if (doc) activate(doc.id);
  else create();
}

/** Before the window closes. False if it has to stay open. */
export async function settleMarkdown(): Promise<boolean> {
  const dirty = dirtyDocs();
  if (dirty.length === 0) return true;
  const what = dirty.length === 1 ? `${dirty[0]!.name} has` : `${dirty.length} documents have`;
  const answer = await askToSave("Close MECH Office?", `${what} changes that are not saved.`);
  if (answer === "cancel") return false;
  if (answer === "save") {
    for (const doc of dirty) if (!(await useMarkdown.getState().save(doc.id))) return false;
  }
  stopDrafts();
  await writeDrafts([]).catch(() => {});
  return true;
}

let draftTimer: number | undefined;
let stopDrafts = () => {};

/** Keeps unsaved text on disk, for a crash, a power cut or an update. */
function keepDrafts(): void {
  let written = "[]";
  const write = () => {
    const drafts: Draft[] = dirtyDocs().map(({ path, name, text, stamp }) => ({ path, name, text, stamp }));
    const json = JSON.stringify(drafts);
    if (json === written) return;
    writeDrafts(drafts).then(
      () => (written = json),
      () => {}, // the next change tries again
    );
  };
  const unsubscribe = useMarkdown.subscribe(() => {
    window.clearTimeout(draftTimer);
    draftTimer = window.setTimeout(write, 800);
  });
  stopDrafts = () => {
    unsubscribe();
    window.clearTimeout(draftTimer);
  };
  write();
}

/** Brings back unsaved text and the files of the last session. */
export async function restoreMarkdown(paths: string[]): Promise<void> {
  const drafts = parseDrafts(await readDrafts().catch(() => null));
  const { openPaths } = useMarkdown.getState();
  await openPaths([...new Set([...paths, ...drafts.flatMap((d) => d.path ?? [])])], true);
  useMarkdown.setState(({ docs }) => {
    const restored = [...docs];
    for (const draft of drafts) {
      const at = draft.path ? restored.findIndex((d) => d.path === draft.path) : -1;
      const file = restored[at];
      if (file) {
        // The file changed since: the draft stays, and saving asks first.
        if (file.text !== draft.text) restored[at] = { ...file, text: draft.text, stamp: draft.stamp, conflict: file.stamp !== draft.stamp, loads: 1 };
      } else {
        restored.push({ id: crypto.randomUUID(), ...draft, stamp: null, saved: "", crlf: false, conflict: false, loads: 0 });
      }
    }
    return { docs: restored };
  });
  keepDrafts();
}
