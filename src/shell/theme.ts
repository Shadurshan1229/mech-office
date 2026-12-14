import { useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { ThemePref } from "../types/settings";
import { useSettings } from "../store/settings";
import { IN_TAURI } from "./platform";

export type ResolvedTheme = "light" | "dark";

const media = () => window.matchMedia("(prefers-color-scheme: dark)");

export function resolveTheme(pref: ThemePref, systemDark: boolean): ResolvedTheme {
  if (pref === "system") return systemDark ? "dark" : "light";
  return pref;
}

export function applyTheme(theme: ResolvedTheme) {
  document.documentElement.dataset.theme = theme;
}

/** Called once before first render so the window never flashes the wrong theme. */
export function applyInitialTheme() {
  applyTheme(resolveTheme("system", media().matches));
}

/**
 * Keeps <html data-theme> in step with the setting. In System mode it follows
 * prefers-color-scheme live. Also sets the native window theme so the macOS
 * traffic lights and Windows frame match.
 */
export function useThemeSync() {
  const pref = useSettings((s) => s.settings.theme);

  useEffect(() => {
    const mq = media();
    const sync = () => applyTheme(resolveTheme(pref, mq.matches));
    sync();
    if (IN_TAURI) {
      getCurrentWindow()
        .setTheme(pref === "system" ? null : pref)
        .catch(() => {
          /* cosmetic only */
        });
    }
    if (pref !== "system") return;
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [pref]);
}
