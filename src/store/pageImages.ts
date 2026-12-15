import { create } from "zustand";
import type { SaveTo } from "./extractImages";

/** Options of PDF to images, per open document. */
export type PageImages = {
  /** Null means every page. Otherwise text like "1-4, 8". */
  range: string | null;
  format: "png" | "jpg";
  dpi: number;
  saveTo: SaveTo;
};

export const DPI_CHOICES = [72, 96, 150, 200, 300, 600];

const DEFAULTS: PageImages = {
  range: null,
  format: "png",
  dpi: 150,
  saveTo: { folder: null, template: "{name}-{page}.{ext}", openFolder: true },
};

type PageImagesState = {
  docs: Record<string, PageImages>;
  patch: (docId: string, change: Partial<PageImages>) => void;
};

export const usePageImages = create<PageImagesState>((set) => ({
  docs: {},
  patch: (docId, change) =>
    set((s) => ({ docs: { ...s.docs, [docId]: { ...(s.docs[docId] ?? DEFAULTS), ...change } } })),
}));

export const pageImagesOf = (docs: Record<string, PageImages>, docId: string): PageImages => docs[docId] ?? DEFAULTS;
