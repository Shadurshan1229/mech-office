import type { Tool } from "../store/ui";

/** The letter of each tool in the workspace. The launcher tiles use the same ones. */
export const TOOL_KEYS: Record<Tool, string> = {
  pages: "V",
  merge: "M",
  split: "S",
  compress: "C",
  sign: "G",
  "extract-images": "I",
  "pdf-to-images": "J",
};

/** Letters belong to the field that has the focus, not to shortcuts. */
export const isTyping = (e: KeyboardEvent): boolean => {
  // The Markdown editor lives in a shadow root, where `target` only names its frame.
  const target = e.composedPath()[0];
  return target instanceof HTMLInputElement || target instanceof HTMLSelectElement || (target instanceof HTMLElement && target.isContentEditable);
};

/** The letter of a shortcut without Ctrl, Cmd or Alt. Null for anything else, and while a window is open over the app. */
export function plainLetter(e: KeyboardEvent): string | null {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || isTyping(e) || document.querySelector("dialog[open]")) return null;
  return /^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : null;
}
