import DOMPurify from "dompurify";
import { Marked } from "marked";
import { escapeHtml } from "../../lib/codeText";
import { colour } from "./highlight";

export type Heading = { id: string; level: number; text: string };
export type MarkdownDoc = { content: DocumentFragment; headings: Heading[]; words: number };

/** GitHub's notes: > [!NOTE] */
const NOTES = ["note", "tip", "important", "warning", "caution"];

/** The settings block that some Markdown files start with. */
export function splitFrontMatter(text: string): { front: string | null; body: string } {
  const found = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  return found ? { front: found[1]!, body: text.slice(found[0].length) } : { front: null, body: text };
}

/** The same addresses as on GitHub, so that links inside a document work. */
const slug = (text: string): string =>
  text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");

const codeBlock = (text: string, language: string) =>
  `<pre data-language="${escapeHtml(language)}"><code>${colour(text, language)}</code></pre>`;

const marked = new Marked({
  gfm: true,
  renderer: { code: ({ text, lang }) => codeBlock(text, lang?.trim().split(/\s+/)[0] ?? "") },
});

/**
 * Only the classes of coloured code stay. Others could use the app's styles to cover the
 * window with something that looks like a part of it.
 */
const purifier = DOMPurify(window);
purifier.addHook("uponSanitizeAttribute", (_, data) => {
  if (data.attrName !== "class") return;
  data.attrValue = data.attrValue
    .split(/\s+/)
    .filter((name) => name.startsWith("hljs-"))
    .join(" ");
});

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ""): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

/** Code gets a head with its language and a copy button. */
function frameCode(content: DocumentFragment) {
  for (const pre of content.querySelectorAll("pre")) {
    const frame = element("div", "md-code");
    const head = element("div", "md-code-head");
    const copy = element("button", "md-copy", "Copy");
    copy.type = "button";
    head.append(element("span", "", pre.dataset.language?.toUpperCase() || "TEXT"), copy);
    pre.replaceWith(frame);
    frame.append(head, pre);
  }
}

function markNotes(content: DocumentFragment) {
  for (const quote of content.querySelectorAll("blockquote")) {
    const first = quote.querySelector("p")?.firstChild;
    const kind = first?.nodeType === Node.TEXT_NODE ? /^\s*\[!(\w+)\]\s*/.exec(first.textContent ?? "") : null;
    const name = kind?.[1]!.toLowerCase() ?? "";
    if (!NOTES.includes(name)) continue;
    first!.textContent = first!.textContent!.slice(kind![0].length);
    quote.className = `md-note md-${name}`;
    quote.prepend(element("strong", "md-note-title", name.toUpperCase()));
  }
}

/** Nothing is loaded from the internet. Pictures beside the file are filled in later (data-address). */
function holdPictures(content: DocumentFragment) {
  for (const image of content.querySelectorAll("img")) {
    const address = image.getAttribute("src") ?? "";
    if (address.startsWith("data:image/")) continue;
    image.removeAttribute("src");
    if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(address)) {
      const chip = element("span", "md-remote", image.alt || "Online picture");
      chip.title = `Not loaded: ${address}`;
      image.replaceWith(chip);
    } else image.dataset.address = address;
  }
}

export function readMarkdown(text: string): MarkdownDoc {
  const { front, body } = splitFrontMatter(text);
  const html = (front === null ? "" : codeBlock(front, "yaml")) + marked.parse(body, { async: false });
  const clean = purifier.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: ["style", "form", "button", "textarea", "select", "dialog", "svg", "math", "audio", "video", "source", "picture"],
    FORBID_ATTR: ["style", "srcset", "autofocus", "popover"],
  });
  const content = clean ?? document.createDocumentFragment();
  holdPictures(content);
  markNotes(content);
  frameCode(content);
  for (const table of content.querySelectorAll("table")) {
    const scroll = element("div", "md-table");
    table.replaceWith(scroll);
    scroll.append(table);
  }
  const used = new Map<string, number>();
  const headings = [...content.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")].map((el) => {
    const name = el.textContent?.trim() ?? "";
    const base = slug(name);
    const times = used.get(base) ?? 0;
    used.set(base, times + 1);
    el.id = times === 0 ? base : `${base}-${times}`;
    return { id: el.id, level: Number(el.tagName[1]), text: name };
  });
  return { content, headings, words: body.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length };
}
