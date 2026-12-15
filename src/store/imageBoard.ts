import { create } from "zustand";
import { closePdf, openImage, toEngineError } from "../lib/engine";
import { fileName } from "../lib/format";
import type { PageSetup } from "../lib/images";
import type { Rotation } from "../lib/pagePlan";
import { useJob } from "./job";
import { useUi } from "./ui";

/** Stands in for a document id: jobs and previews of this tool belong to no PDF. */
export const IMAGES_ID = "images";

/** An image file that becomes one page. */
export type BoardImage = {
  key: string;
  path: string;
  name: string;
  rotation: Rotation;
  /** Null until the file has been read. */
  file: { widthPx: number; heightPx: number; sizeBytes: number; url: string } | null;
};

type ImageBoardState = {
  images: BoardImage[];
  setup: PageSetup;
  /** Null = suggested from the image names. */
  outName: string | null;
  add: (paths: string[]) => Promise<void>;
  /** Puts one image at the place of another. */
  move: (key: string, over: string) => void;
  rotate: (key: string) => void;
  remove: (key: string) => void;
  patch: (change: { setup?: PageSetup; outName?: string | null }) => void;
  clear: () => void;
};

const PREVIEW_SIDE = 320;
const PARALLEL = 3;
const EMPTY = { images: [], outName: null };

export const isImage = (path: string): boolean => /\.(jpe?g|png|hei[cf])$/i.test(path);

/** Deleting old previews must be over before new ones are made. */
let cleared: Promise<unknown> = Promise.resolve();

/** Images to PDF: the files picked so far, in page order. */
export const useImageBoard = create<ImageBoardState>((set, get) => ({
  ...EMPTY,
  setup: { a4: false, orientation: "auto", marginMm: 0 },

  add: async (paths) => {
    // After a finished PDF, new files start a new one.
    const { job } = useJob.getState();
    if (job?.docId === IMAGES_ID && job.status === "done") get().clear();
    const added = paths.map((path): BoardImage => ({
      key: crypto.randomUUID(),
      path,
      name: fileName(path),
      rotation: 0,
      file: null,
    }));
    set((s) => ({ images: [...s.images, ...added] }));
    await cleared;
    const waiting = [...added];
    const errors: string[] = [];
    const work = async () => {
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        const { key, path, name } = next;
        if (!get().images.some((i) => i.key === key)) continue; // removed meanwhile
        try {
          const file = await openImage(path, PREVIEW_SIDE);
          set((s) => ({ images: s.images.map((i) => (i.key === key ? { ...i, file } : i)) }));
        } catch (e) {
          const { message } = toEngineError(e);
          errors.push(message.includes(name) ? message : `${name}: ${message}`);
          set((s) => ({ images: s.images.filter((i) => i.key !== key) }));
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, work));
    if (errors.length > 0) useUi.getState().showNotice(errors.join("\n"));
  },

  move: (key, over) =>
    set((s) => {
      const from = s.images.findIndex((i) => i.key === key);
      const to = s.images.findIndex((i) => i.key === over);
      if (from === -1 || to === -1) return s;
      const images = [...s.images];
      images.splice(to, 0, ...images.splice(from, 1));
      return { images };
    }),

  rotate: (key) =>
    set((s) => ({
      images: s.images.map((i) => (i.key === key ? { ...i, rotation: ((i.rotation + 90) % 360) as Rotation } : i)),
    })),

  remove: (key) => set((s) => ({ images: s.images.filter((i) => i.key !== key) })),
  patch: (change) => set(change),

  clear: () => {
    set(EMPTY);
    const { job, dismiss } = useJob.getState();
    if (job?.docId === IMAGES_ID) dismiss();
    cleared = closePdf(IMAGES_ID).catch(() => {
      /* the previews go when the app closes */
    });
  },
}));
