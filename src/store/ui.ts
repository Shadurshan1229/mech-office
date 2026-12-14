import { create } from "zustand";

/** Single window, no router: the current screen lives here (CLAUDE.md). */
export type Screen = "launcher" | "workspace" | "settings";

type UiState = {
  screen: Screen;
  setScreen: (s: Screen) => void;
};

export const useUi = create<UiState>((set) => ({
  screen: "launcher",
  setScreen: (screen) => set({ screen }),
}));
