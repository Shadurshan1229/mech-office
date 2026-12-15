import { create } from "zustand";

/** Single window, no router: the current screen lives here (CLAUDE.md). */
export type Screen = "launcher" | "workspace" | "settings";

type UiState = {
  screen: Screen;
  setScreen: (s: Screen) => void;
  /** Error shown under the toolbar until dismissed. */
  notice: string | null;
  showNotice: (message: string) => void;
  clearNotice: () => void;
  /** A file is being dragged over the window. */
  dragging: boolean;
  setDragging: (d: boolean) => void;
};

export const useUi = create<UiState>((set) => ({
  screen: "launcher",
  setScreen: (screen) => set({ screen }),
  notice: null,
  showNotice: (notice) => set({ notice }),
  clearNotice: () => set({ notice: null }),
  dragging: false,
  setDragging: (dragging) => set({ dragging }),
}));
