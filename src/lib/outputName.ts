/** Output names and paths. Rust has the last word on names, and never replaces a file. */

const separator = (path: string) => (path.includes("\\") ? "\\" : "/");

export const folderOf = (path: string): string => {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  // Keep the separator of a root folder: "C:\" and "/".
  return cut <= 0 || path[cut - 1] === ":" ? path.slice(0, cut + 1) : path.slice(0, cut);
};

export const joinPath = (folder: string, name: string): string =>
  /[\\/]$/.test(folder) ? folder + name : folder + separator(folder) + name;

export const stem = (name: string): string => name.replace(/\.pdf$/i, "");

export const withPdf = (name: string): string => `${stem(name.trim())}.pdf`;

/** Swaps characters that Windows or macOS do not allow, so the name shown is the name on disk. */
export const safeName = (name: string): string => name.replace(/[<>:"/\\|?*]/g, "-");

/** `{name} - {tool}.pdf` with the suffix from settings (ADR-004). */
export const toolName = (source: string, suffix: string, tool: string): string =>
  `${stem(source)}${suffix.replaceAll("{tool}", tool)}.pdf`;

/** "a + b.pdf", or "a + 3 more.pdf" when the list gets long. */
export function mergedName(files: string[]): string {
  const names = files.map(stem);
  const joined = names.join(" + ");
  if (names.length <= 3 && joined.length <= 80) return `${joined}.pdf`;
  return `${names[0]} + ${names.length - 1} more.pdf`;
}

/** Fills in `{name}` and `{n}`. */
export const partName = (template: string, source: string, n: number): string =>
  withPdf(safeName(template.replaceAll("{name}", stem(source)).replaceAll("{n}", String(n))));
