import { create } from "zustand";

/** No router: the current screen lives here (CLAUDE.md). "home" is the suite, "launcher" the PDF tools. */
export type Screen = "home" | "launcher" | "workspace" | "images" | "markdown" | "office" | "settings";
/** What the workspace shows. Organize and extract pages share the merge board. */
export type Tool = "pages" | "merge" | "split" | "compress" | "sign" | "extract-images" | "pdf-to-images";

/** Pages of the Settings screen (Figma 136:3212). */
export type SettingsPage = "general" | "appearance" | "signatures" | "defaults" | "shortcuts" | "privacy" | "about";

type UiState = {
  screen: Screen;
  setScreen: (s: Screen) => void;
  /** The Settings tab is open, in front or not. */
  settingsOpen: boolean;
  settingsPage: SettingsPage;
  setSettingsPage: (p: SettingsPage) => void;
  /** The screen to go back to when Settings closes. */
  back: Screen;
  tool: Tool;
  setTool: (t: Tool) => void;
  /** Error shown under the toolbar until dismissed. */
  notice: string | null;
  showNotice: (message: string) => void;
  clearNotice: () => void;
  /** A short message that goes away by itself. */
  tip: string | null;
  showTip: (message: string) => void;
  /** A file is being dragged over the window. */
  dragging: boolean;
  setDragging: (d: boolean) => void;
};

let tipTimer: number | undefined;

export const useUi = create<UiState>((set) => ({
  screen: "home",
  setScreen: (screen) =>
    set((s) =>
      screen === "settings" ? { screen, settingsOpen: true, back: s.screen === "settings" ? s.back : s.screen } : { screen },
    ),
  settingsOpen: false,
  settingsPage: "general",
  setSettingsPage: (settingsPage) => set({ settingsPage }),
  back: "home",
  tool: "pages",
  setTool: (tool) => set({ tool }),
  notice: null,
  showNotice: (notice) => set({ notice }),
  clearNotice: () => set({ notice: null }),
  tip: null,
  showTip: (tip) => {
    window.clearTimeout(tipTimer);
    tipTimer = window.setTimeout(() => set({ tip: null }), 3000);
    set({ tip });
  },
  dragging: false,
  setDragging: (dragging) => set({ dragging }),
}));
