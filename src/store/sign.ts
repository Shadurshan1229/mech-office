import { create } from "zustand";
import { drawDate, type DatePicture } from "../lib/ink";
import { dateText, type Placement } from "../lib/sign";

export type NewMode = "draw" | "type" | "import";

export type SignOptions = {
  addDate: boolean;
  lockRatio: boolean;
  everyPage: boolean;
  flatten: boolean;
};

type SignState = {
  /** Signatures placed on each open document. */
  placements: Record<string, Placement[]>;
  /** The placement with handles. */
  activeId: string | null;
  options: SignOptions;
  /** Today's date as a picture. */
  date: DatePicture | null;
  /** The New signature window, with the file it starts from. */
  creating: { mode: NewMode; file?: string } | null;
  place: (docId: string, placement: Placement) => void;
  change: (docId: string, id: string, change: (p: Placement) => Placement) => void;
  remove: (docId: string, id: string) => void;
  /** Takes a deleted signature off every page. */
  forget: (signatureId: string) => void;
  activate: (id: string | null) => void;
  setOptions: (change: Partial<SignOptions>) => void;
  loadDate: () => Promise<void>;
  setCreating: (creating: SignState["creating"]) => void;
};

let dateShown = "";

export const useSign = create<SignState>((set) => {
  const edit = (docId: string, change: (list: Placement[]) => Placement[]) =>
    set((s) => ({ placements: { ...s.placements, [docId]: change(s.placements[docId] ?? []) } }));

  return {
    placements: {},
    activeId: null,
    options: { addDate: true, lockRatio: true, everyPage: false, flatten: true },
    date: null,
    creating: null,

    place: (docId, placement) => {
      edit(docId, (list) => [...list, placement]);
      set({ activeId: placement.id });
    },
    change: (docId, id, change) => edit(docId, (list) => list.map((p) => (p.id === id ? change(p) : p))),
    remove: (docId, id) => {
      edit(docId, (list) => list.filter((p) => p.id !== id));
      set({ activeId: null });
    },
    forget: (signatureId) =>
      set((s) => ({
        placements: Object.fromEntries(
          Object.entries(s.placements).map(([docId, list]) => [docId, list.filter((p) => p.signatureId !== signatureId)]),
        ),
      })),
    activate: (activeId) => set({ activeId }),
    setOptions: (change) => set((s) => ({ options: { ...s.options, ...change } })),

    // Asked again each time the tool opens, in case the app stayed open overnight.
    loadDate: async () => {
      const text = dateText(new Date());
      if (text === dateShown) return;
      const date = await drawDate(text);
      dateShown = text;
      set({ date });
    },
    setCreating: (creating) => set({ creating }),
  };
});
