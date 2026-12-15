import { create } from "zustand";
import { listImages, previewImage, toEngineError } from "../lib/engine";
import { defaultFilter, type ImageFilter, type ImageFormat, type ImageInfo } from "../lib/images";

/** Where exported images go and how they are named. Shared by extract images and PDF to images. */
export type SaveTo = {
  /** A folder the user chose. Null saves in a new folder next to the PDF. */
  folder: string | null;
  template: string;
  openFolder: boolean;
};

export type Extraction = {
  images: ImageInfo[];
  filter: ImageFilter;
  format: ImageFormat;
  saveTo: SaveTo;
  /** Images the user does not want. Everything else that is shown gets exported. */
  off: Set<number>;
  /** Preview URLs by image id. Null if the image cannot be read. */
  previews: Record<number, string | null>;
};

type Entry = Extraction | { error: string };

type ExtractState = {
  docs: Record<string, Entry>;
  load: (docId: string) => Promise<void>;
  patch: (docId: string, change: Partial<Extraction>) => void;
  preview: (docId: string, id: number) => void;
};

/** Card width times the sharpest display scale in use. */
const PREVIEW_SIDE = 464;
const PARALLEL = 4;

export const useExtractImages = create<ExtractState>((set, get) => {
  const waiting: { docId: string; id: number }[] = [];
  const asked = new Set<string>();
  let working = 0;

  const patch = (docId: string, change: (e: Extraction) => Partial<Extraction>) =>
    set((s) => {
      const entry = s.docs[docId];
      return entry && !("error" in entry) ? { docs: { ...s.docs, [docId]: { ...entry, ...change(entry) } } } : s;
    });

  const work = async () => {
    if (working >= PARALLEL) return;
    working++;
    // Newest first: those are the cards the user just scrolled to.
    for (let next = waiting.pop(); next; next = waiting.pop()) {
      const { docId, id } = next;
      const url = await previewImage(docId, id, PREVIEW_SIDE).catch(() => null);
      patch(docId, (e) => ({
        previews: { ...e.previews, [id]: url },
        off: url === null ? new Set([...e.off, id]) : e.off,
      }));
    }
    working--;
  };

  return {
    docs: {},

    load: async (docId) => {
      const entry = get().docs[docId];
      if (entry && !("error" in entry)) return;
      let loaded: Entry;
      try {
        const images = await listImages(docId);
        loaded = {
          images,
          filter: defaultFilter(images),
          format: "original",
          saveTo: { folder: null, template: "{page}-{index}.{ext}", openFolder: true },
          off: new Set(),
          previews: {},
        };
      } catch (e) {
        loaded = { error: toEngineError(e).message };
      }
      set((s) => ({ docs: { ...s.docs, [docId]: loaded } }));
    },

    patch: (docId, change) => patch(docId, () => change),

    preview: (docId, id) => {
      const key = `${docId} ${id}`;
      if (asked.has(key)) return;
      asked.add(key);
      waiting.push({ docId, id });
      void work();
    },
  };
});
