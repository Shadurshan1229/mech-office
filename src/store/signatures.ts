import { create } from "zustand";
import { addSignature, listSignatures, removeSignature, toEngineError, type Signature, type SignatureKind } from "../lib/engine";
import { useSign } from "./sign";
import { useUi } from "./ui";

type SignaturesState = {
  /** Newest first. */
  list: Signature[];
  /** The one a click on a page places. */
  selectedId: string | null;
  load: () => Promise<void>;
  select: (id: string) => void;
  /** Saves a finished picture and selects it. Resolves to what went wrong, if anything. */
  add: (name: string, kind: SignatureKind, png: Uint8Array) => Promise<string | null>;
  remove: (id: string) => Promise<void>;
};

/** Saved signatures. They live in the app data folder of this device and nowhere else (ADR-007). */
export const useSignatures = create<SignaturesState>((set) => ({
  list: [],
  selectedId: null,

  load: async () => {
    try {
      const list = await listSignatures();
      set({ list, selectedId: list[0]?.id ?? null });
    } catch {
      /* not running inside Tauri */
    }
  },

  select: (selectedId) => set({ selectedId }),

  add: async (name, kind, png) => {
    try {
      const signature = await addSignature(name, kind, png);
      set((s) => ({ list: [signature, ...s.list], selectedId: signature.id }));
      return null;
    } catch (e) {
      return toEngineError(e).message;
    }
  },

  remove: async (id) => {
    try {
      await removeSignature(id);
    } catch (e) {
      useUi.getState().showNotice(toEngineError(e).message);
      return;
    }
    useSign.getState().forget(id);
    set((s) => {
      const list = s.list.filter((i) => i.id !== id);
      return { list, selectedId: s.selectedId === id ? (list[0]?.id ?? null) : s.selectedId };
    });
  },
}));

export const ratioOf = (s: Signature): number => s.widthPx / s.heightPx;
