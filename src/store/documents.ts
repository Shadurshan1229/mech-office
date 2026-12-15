import { create } from "zustand";
import { closePdf, filesExist, onThumbReady, openPdf, renderThumbs, toEngineError } from "../lib/engine";
import { fileName } from "../lib/format";
import { addFile } from "../lib/pagePlan";
import { clampZoom } from "../lib/zoom";
import { useBoards, usedElsewhere } from "./boards";
import { useRecent } from "./recent";
import { useUi } from "./ui";

/** A PDF open in the engine (DATA_MODELS.md). Its page plan lives in the boards store. */
export type OpenDocument = {
  docId: string;
  path: string;
  name: string;
  sizeBytes: number;
  pageCount: number;
  /** [width, height] per page in PDF points. */
  pageSizes: [number, number][];
  /** 1 = 100%. Null until the canvas picks a starting zoom that fits. */
  zoom: number | null;
  /** 0-based page in view. */
  page: number;
  /** The tab was closed, but another document's board still uses the file. */
  hidden: boolean;
};

type DocumentsState = {
  docs: OpenDocument[];
  activeId: string | null;
  /** Thumbnail URLs by docId, sparse until each one streams in. */
  thumbs: Record<string, string[]>;
  /** Set to jump the canvas to a page. `nonce` makes repeat jumps to one page distinct. */
  jump: { docId: string; page: number; nonce: number } | null;
  opening: boolean;
  /** Files that were moved or deleted while open. */
  gone: ReadonlySet<string>;
  checkGone: () => Promise<void>;
  /** Opens the tabs of the last session. Without `active`, the home screen stays in front. */
  restore: (paths: string[], active: string | null) => Promise<void>;
  openPaths: (paths: string[]) => Promise<void>;
  /** Opens one file in a preview window: not in the recent list, and without thumbnails. */
  preview: (path: string) => Promise<void>;
  /** Opens files and adds them to this document's merge board, without leaving it. */
  appendPaths: (docId: string, paths: string[]) => Promise<void>;
  close: (docId: string) => void;
  activate: (docId: string) => void;
  setZoom: (docId: string, zoom: number) => void;
  setPage: (docId: string, page: number) => void;
  goToPage: (docId: string, page: number) => void;
};

const THUMB_WIDTH = 96;
const isPdf = (path: string) => /\.pdf$/i.test(path);

export const useDocuments = create<DocumentsState>((set, get) => {
  const patch = (docId: string, change: Partial<OpenDocument>) =>
    set((s) => ({ docs: s.docs.map((d) => (d.docId === docId ? { ...d, ...change } : d)) }));

  /** Opens one file, or finds it if it is open. Returns its id, or a message to show if it failed. */
  const openOne = async (path: string, remember = true, withThumbs = true): Promise<{ docId: string } | { error: string }> => {
    const name = fileName(path);
    if (!isPdf(path)) return { error: `${name} is not a PDF.` };
    const existing = get().docs.find((d) => d.path === path);
    if (existing) {
      patch(existing.docId, { hidden: false });
      useBoards.getState().ensure(existing.docId, existing.pageCount);
      return { docId: existing.docId };
    }
    try {
      const { docId, pageCount, sizeBytes, pageSizes } = await openPdf(path);
      const doc: OpenDocument = { docId, path, name, sizeBytes, pageCount, pageSizes, zoom: null, page: 0, hidden: false };
      set((s) => ({ docs: [...s.docs, doc], thumbs: { ...s.thumbs, [docId]: [] } }));
      useBoards.getState().ensure(docId, pageCount);
      if (withThumbs) {
        renderThumbs(docId, Math.ceil(THUMB_WIDTH * window.devicePixelRatio)).catch(() => {
          /* pages keep their blank placeholder */
        });
      }
      if (remember) void useRecent.getState().add({ path, name, sizeBytes, pageCount, openedAt: new Date().toISOString() });
      return { docId };
    } catch (e) {
      void useRecent.getState().checkMissing();
      return { error: `${name}: ${toEngineError(e).message}` };
    }
  };

  // Opens run one after another, so dropping the same file twice cannot open two tabs.
  let queue: Promise<void> = Promise.resolve();
  const enqueue = (paths: string[], onOpen: (docId: string) => void, remember = true, withThumbs = true): Promise<void> => {
    if (paths.length === 0) return queue;
    queue = queue.then(async () => {
      useUi.getState().clearNotice();
      set({ opening: true });
      const errors: string[] = [];
      for (const path of paths) {
        const result = await openOne(path, remember, withThumbs);
        if ("error" in result) errors.push(result.error);
        else onOpen(result.docId);
      }
      set({ opening: false });
      if (errors.length > 0) useUi.getState().showNotice(errors.join("\n"));
    });
    return queue;
  };

  /** Lets go of files that have no tab and are on no board any more. */
  const releaseHidden = () => {
    const gone = get().docs.filter((d) => d.hidden && !usedElsewhere(d.docId));
    if (gone.length === 0) return;
    const ids = new Set(gone.map((d) => d.docId));
    set((s) => ({
      docs: s.docs.filter((d) => !ids.has(d.docId)),
      thumbs: Object.fromEntries(Object.entries(s.thumbs).filter(([id]) => !ids.has(id))),
    }));
    for (const id of ids) {
      closePdf(id).catch(() => {
        /* already gone */
      });
    }
  };

  return {
    docs: [],
    activeId: null,
    thumbs: {},
    jump: null,
    opening: false,
    gone: new Set(),

    checkGone: async () => {
      const paths = get().docs.map((d) => d.path);
      if (paths.length === 0) return;
      try {
        const exists = await filesExist(paths);
        const gone = new Set(paths.filter((_, i) => !exists[i]));
        if (gone.size > 0 || get().gone.size > 0) set({ gone });
      } catch {
        /* keep the last known state */
      }
    },

    // The recent list keeps its order: nobody opened these files just now.
    restore: (paths, active) =>
      enqueue(
        paths,
        (docId) => {
          if (get().docs.find((d) => d.docId === docId)?.path === active) get().activate(docId);
        },
        false,
      ),

    preview: (path) => enqueue([path], (docId) => get().activate(docId), false, false),

    openPaths: (paths) =>
      enqueue(paths, (docId) => {
        // From home, a file opens for reading. A launcher tile picks its tool afterwards.
        if (useUi.getState().screen !== "workspace") useUi.getState().setTool("pages");
        get().activate(docId);
      }),

    appendPaths: (owner, paths) =>
      enqueue(paths, (docId) => {
        const doc = get().docs.find((d) => d.docId === docId);
        if (doc) useBoards.getState().edit(owner, (plan) => addFile(plan, docId, doc.pageCount));
      }),

    close: (docId) => {
      const { docs, activeId } = get();
      const tabs = docs.filter((d) => !d.hidden);
      const index = tabs.findIndex((d) => d.docId === docId);
      if (index === -1) return;
      const rest = tabs.filter((d) => d.docId !== docId);
      const next = activeId === docId ? (rest[Math.min(index, rest.length - 1)]?.docId ?? null) : activeId;
      patch(docId, { hidden: true });
      useBoards.getState().drop(docId);
      set({ activeId: next });
      if (rest.length === 0 && useUi.getState().screen === "workspace") useUi.getState().setScreen("launcher");
      releaseHidden();
    },

    activate: (docId) => {
      set({ activeId: docId });
      useUi.getState().setScreen("workspace");
    },

    setZoom: (docId, zoom) => patch(docId, { zoom: clampZoom(zoom) }),
    setPage: (docId, page) => {
      if (get().docs.find((d) => d.docId === docId)?.page !== page) patch(docId, { page });
    },
    goToPage: (docId, page) => {
      const doc = get().docs.find((d) => d.docId === docId);
      if (!doc) return;
      const target = Math.min(Math.max(page, 0), doc.pageCount - 1);
      patch(docId, { page: target });
      set((s) => ({ jump: { docId, page: target, nonce: (s.jump?.nonce ?? 0) + 1 } }));
    },
  };
});

export const activeDocument = () => {
  const { docs, activeId } = useDocuments.getState();
  return docs.find((d) => d.docId === activeId) ?? null;
};

export const useActiveDocument = () => useDocuments((s) => s.docs.find((d) => d.docId === s.activeId) ?? null);

/**
 * Collects `thumb-ready` events and applies them in small batches, so a long document does
 * not trigger one React render per page. Call once at startup.
 */
export function listenForThumbs(): void {
  let pending: { docId: string; index: number; url: string }[] = [];
  let timer: number | undefined;
  const flush = () => {
    timer = undefined;
    const batch = pending;
    pending = [];
    useDocuments.setState((s) => {
      const thumbs = { ...s.thumbs };
      const copied = new Set<string>();
      for (const { docId, index, url } of batch) {
        const current = thumbs[docId];
        if (!current) continue; // closed meanwhile
        if (!copied.has(docId)) {
          thumbs[docId] = [...current];
          copied.add(docId);
        }
        thumbs[docId]![index] = url;
      }
      return { thumbs };
    });
  };
  onThumbReady((docId, index, url) => {
    pending.push({ docId, index, url });
    timer ??= window.setTimeout(flush, 50);
  }).catch(() => {
    /* not running inside Tauri */
  });
}
