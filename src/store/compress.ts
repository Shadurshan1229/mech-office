import { create } from "zustand";
import { estimateCompress, toEngineError, type CompressEstimate } from "../lib/engine";
import type { CompressOptions } from "../lib/compress";

type Entry = CompressEstimate | { error: string };

type CompressState = {
  /** Options per open document. Missing means the default preset. */
  options: Record<string, CompressOptions>;
  estimates: Record<string, Entry>;
  setOptions: (docId: string, options: CompressOptions) => void;
  /** Works out the estimates that are missing, in this order. Replaces what was still waiting. */
  estimate: (docId: string, wanted: CompressOptions[]) => void;
};

export const estimateKey = (docId: string, options: CompressOptions): string => `${docId} ${JSON.stringify(options)}`;

export const useCompress = create<CompressState>((set, get) => {
  let waiting: { docId: string; options: CompressOptions }[] = [];
  let working = false;

  // One at a time: each one already uses every processor core.
  const work = async () => {
    if (working) return;
    working = true;
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const key = estimateKey(next.docId, next.options);
      if (get().estimates[key]) continue;
      let entry: Entry;
      try {
        entry = await estimateCompress(next.docId, next.options);
      } catch (e) {
        entry = { error: toEngineError(e).message };
      }
      set((s) => ({ estimates: { ...s.estimates, [key]: entry } }));
    }
    working = false;
  };

  return {
    options: {},
    estimates: {},
    setOptions: (docId, options) => set((s) => ({ options: { ...s.options, [docId]: options } })),
    estimate: (docId, wanted) => {
      waiting = wanted.map((options) => ({ docId, options }));
      void work();
    },
  };
});
