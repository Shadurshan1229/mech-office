import { create } from "zustand";
import { closePdf, onThumbReady, openPdf, renderThumbs, toEngineError } from "../lib/engine";
import { fileName } from "../lib/format";
import { clampZoom } from "../lib/zoom";
import { useRecent } from "./recent";
import { useUi } from "./ui";

/** A PDF open in a tab (DATA_MODELS.md). The page plan (`pages`, `dirty`) arrives with Phase 3. */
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
};

type DocumentsState = {
  docs: OpenDocument[];
  activeId: string | null;
  /** Thumbnail URLs by docId, sparse until each one streams in. */
  thumbs: Record<string, string[]>;
  /** Set to jump the canvas to a page. `nonce` makes repeat jumps to one page distinct. */
  jump: { docId: string; page: number; nonce: number } | null;
  opening: boolean;
  openPaths: (paths: string[]) => Promise<void>;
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

  /** Opens one file. Returns a message to show if it failed. */
  const openOne = async (path: string): Promise<string | null> => {
    const name = fileName(path);
    if (!isPdf(path)) return `${name}: only PDF files can be opened for now.`;
    const existing = get().docs.find((d) => d.path === path);
    if (existing) {
      get().activate(existing.docId);
      return null;
    }
    try {
      const { docId, pageCount, sizeBytes, pageSizes } = await openPdf(path);
      const doc: OpenDocument = { docId, path, name, sizeBytes, pageCount, pageSizes, zoom: null, page: 0 };
      set((s) => ({ docs: [...s.docs, doc], thumbs: { ...s.thumbs, [docId]: [] } }));
      get().activate(docId);
      renderThumbs(docId, Math.ceil(THUMB_WIDTH * window.devicePixelRatio)).catch(() => {
        /* pages keep their blank placeholder */
      });
      void useRecent.getState().add({ path, name, sizeBytes, pageCount, openedAt: new Date().toISOString() });
      return null;
    } catch (e) {
      void useRecent.getState().checkMissing();
      return `${name}: ${toEngineError(e).message}`;
    }
  };

  // Opens run one after another, so dropping the same file twice cannot open two tabs.
  let queue: Promise<void> = Promise.resolve();

  return {
    docs: [],
    activeId: null,
    thumbs: {},
    jump: null,
    opening: false,

    openPaths: (paths) => {
      if (paths.length === 0) return queue;
      queue = queue.then(async () => {
        useUi.getState().clearNotice();
        set({ opening: true });
        const errors: string[] = [];
        for (const path of paths) {
          const error = await openOne(path);
          if (error) errors.push(error);
        }
        set({ opening: false });
        if (errors.length > 0) useUi.getState().showNotice(errors.join("\n"));
      });
      return queue;
    },

    close: (docId) => {
      const { docs, activeId, thumbs } = get();
      const index = docs.findIndex((d) => d.docId === docId);
      if (index === -1) return;
      const rest = docs.filter((d) => d.docId !== docId);
      const { [docId]: _closed, ...otherThumbs } = thumbs;
      const next = activeId === docId ? (rest[Math.min(index, rest.length - 1)]?.docId ?? null) : activeId;
      set({ docs: rest, thumbs: otherThumbs, activeId: next });
      if (rest.length === 0 && useUi.getState().screen === "workspace") useUi.getState().setScreen("launcher");
      closePdf(docId).catch(() => {
        /* already gone */
      });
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
