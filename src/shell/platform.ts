import { isTauri } from "@tauri-apps/api/core";
import { platform as osPlatform } from "@tauri-apps/plugin-os";

/**
 * The one place UI code branches on OS (ADR-009).
 * Windows (and anything not macOS): custom title bar with in-window controls.
 * macOS: overlay title bar, native traffic lights, 76 px left inset.
 */
export type Platform = "windows" | "macos" | "other";

function detect(): Platform {
  if (isTauri()) {
    try {
      const p = osPlatform();
      if (p === "windows") return "windows";
      if (p === "macos") return "macos";
      return "other";
    } catch {
      /* fall through to the user agent */
    }
  }
  const ua = navigator.userAgent;
  if (/Mac/i.test(ua)) return "macos";
  if (/Win/i.test(ua)) return "windows";
  return "other";
}

export const PLATFORM: Platform = detect();
export const IS_MAC = PLATFORM === "macos";
export const IN_TAURI = isTauri();

/** Uses native traffic lights instead of drawing window controls. */
export const NATIVE_WINDOW_CONTROLS = IS_MAC;

/** File types for images to PDF. Only macOS can read HEIC photos by itself. */
export const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", ...(IS_MAC ? ["heic", "heif"] : [])];

/** Spreadsheets that the preview window shows. The same list as in src-tauri/src/windows.rs. */
export const TABLE_EXTENSIONS = ["xlsx", "xlsm", "xlsb", "xls", "ods", "csv", "tsv"];

/** PowerPoint, Word, Markdown, text and code, also shown by the preview window. The same lists as in windows.rs. */
export const SLIDE_EXTENSIONS = ["pptx", "pptm", "ppsx", "ppt"];
export const WORD_EXTENSIONS = ["docx", "docm", "dotx", "doc"];
export const MARKDOWN_EXTENSIONS = ["md", "markdown", "mdx"];
export const CODE_EXTENSIONS = (
  "txt log json jsonc xml yml yaml toml ini conf properties env html htm css scss less js mjs cjs jsx ts mts cts tsx vue svelte py rb php java kt kts " +
  "scala go rs swift dart c h cc cpp hpp cs m sql graphql lua r pl sh bash zsh ps1 psm1 bat cmd diff patch tex dockerfile"
).split(" ");

/** What Write, Grid and Deck can open. The others are old formats that only have a preview. */
export const EDITABLE = {
  write: ["docx", "docm", "dotx"],
  grid: TABLE_EXTENSIONS,
  deck: ["pptx", "pptm", "ppsx"],
};

/** Shortcut modifier label shown in the UI: CTRL on Windows, CMD on macOS. */
export const MOD_LABEL = IS_MAC ? "CMD" : "CTRL";
