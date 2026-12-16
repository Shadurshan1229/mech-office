import { gfm } from "@joplin/turndown-plugin-gfm";
import TurndownService from "turndown";

/** What a page has besides its text. Forms go too, but the boxes of task lists are inputs. */
const NOT_TEXT =
  "script, style, noscript, template, iframe, object, embed, svg, canvas, audio, video, link, meta, title, nav, button, select, textarea, dialog, input:not([type=checkbox])";
/** Only then is a paste worth converting. Code editors put their colours on the clipboard as plain spans. */
const WORTH_IT = "h1, h2, h3, h4, h5, h6, ul, ol, table, a[href], strong, b, em, i, blockquote, img[src], pre code, hr";

const service = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-", hr: "---", emDelimiter: "*" });
service.use(gfm);
// The library's own rule puts three spaces after each mark.
service.addRule("listItem", {
  filter: "li",
  replacement: (content, node) => {
    const list = node.parentNode as HTMLElement | null;
    const items = list ? [...list.children].filter((c) => c.nodeName === "LI") : [];
    const start = Number(list?.getAttribute("start") ?? 1);
    const mark = list?.nodeName === "OL" ? `${start + items.indexOf(node as HTMLElement)}. ` : "- ";
    const text = content.trim().replace(/^\[( |x)\]\s+/, "[$1] ").replace(/\n(?=[^\n])/g, `\n${" ".repeat(mark.length)}`);
    return `${mark}${text}${node.nextSibling ? "\n" : ""}`;
  },
});

/** Reads a page without running or loading anything in it. */
function parse(html: string): HTMLElement {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  for (const el of body.querySelectorAll(NOT_TEXT)) el.remove();
  // Google Docs puts everything that is copied into a <b> that is not bold.
  for (const el of body.querySelectorAll<HTMLElement>("b, strong")) {
    if (/font-weight:\s*(normal|400)/.test(el.getAttribute("style") ?? "")) el.replaceWith(...el.childNodes);
  }
  // Such addresses do nothing in a document, or should not.
  for (const el of body.querySelectorAll("a[href]")) {
    if (/^\s*(javascript|data|vbscript):/i.test(el.getAttribute("href")!)) el.replaceWith(...el.childNodes);
  }
  return body;
}

const convert = (root: HTMLElement): string =>
  service
    .turndown(root)
    .replace(/ /g, " ")
    .trim();

/** A whole HTML file as Markdown. Takes the main part of the page when it says which one that is. */
export function htmlToMarkdown(html: string): string {
  const body = parse(html);
  const text = convert(body.querySelector<HTMLElement>("main, [role=main]") ?? body.querySelector("article") ?? body);
  return text && `${text}\n`;
}

/** Copied rich text as Markdown. Null when the plain text says the same. */
export function pastedMarkdown(html: string): string | null {
  const body = parse(html);
  return body.querySelector(WORTH_IT) ? convert(body) : null;
}
