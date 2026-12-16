import hljs from "highlight.js/lib/common";
import dart from "highlight.js/lib/languages/dart";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import dos from "highlight.js/lib/languages/dos";
import latex from "highlight.js/lib/languages/latex";
import powershell from "highlight.js/lib/languages/powershell";
import properties from "highlight.js/lib/languages/properties";
import scala from "highlight.js/lib/languages/scala";
import { escapeHtml } from "../../lib/codeText";

const MORE = { dart, dockerfile, dos, latex, powershell, properties, scala };
for (const [name, language] of Object.entries(MORE)) hljs.registerLanguage(name, language);

/** Endings and names that the highlighter does not know by itself. */
const OTHER: Record<string, string> = {
  vue: "xml",
  svelte: "xml",
  htm: "xml",
  conf: "ini",
  env: "properties",
  ".env": "properties",
  ".editorconfig": "ini",
  psm1: "powershell",
  kts: "kotlin",
  m: "objectivec",
  mdx: "markdown",
};

/** Colouring more than this takes too long. It is shown in one colour. */
const MAX_COLOURED = 600_000;

const known = (name: string): string | null => {
  const language = OTHER[name] ?? name;
  return hljs.getLanguage(language) ? language : null;
};

export const languageOfFile = (name: string): string | null => {
  const lower = name.toLowerCase();
  return known(lower) ?? known(lower.split(".").at(-1)!);
};

/** Code as safe HTML, with classes for the colours. */
export function colour(code: string, language: string | null): string {
  const name = language && known(language.toLowerCase());
  if (!name || code.length > MAX_COLOURED) return escapeHtml(code);
  return hljs.highlight(code, { language: name, ignoreIllegals: true }).value;
}
