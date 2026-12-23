import { defaultOptions, parseAsync, renderDocument } from "docx-preview";
import JSZip from "jszip";
import { countWords } from "../../lib/words";
import { PAGE_MARK, PAGES_MARK, tidyDocument, tidyPart } from "./wordXml";

/** A small file can unpack to a huge one. */
const MAX_UNPACKED = 600 * 1024 * 1024;

/** Fonts from Office are often missing, above all on a Mac. Without a second choice, everything would turn into Times. */
const SERIF = /times|cambria|georgia|garamond|palatino|book antiqua|bookman|century|constantia|baskerville|didot|bodoni|rockwell|serif|roman|minion|caslon/i;
const MONO = /courier|consolas|mono|menlo|lucida console/i;
const SIMILAR: [RegExp, string][] = [
  [/calibri/i, "Carlito"],
  [/cambria/i, "Caladea"],
  [/arial|helvetica/i, "Arial, Helvetica"],
];

export function withSpareFonts(fonts: string): string {
  if (!fonts || /^var\(|^inherit/.test(fonts)) return fonts;
  const similar = SIMILAR.find(([name]) => name.test(fonts))?.[1];
  const spare = MONO.test(fonts) ? "monospace" : SERIF.test(fonts) && !/sans/i.test(fonts) ? '"Times New Roman", serif' : '"Segoe UI", "Helvetica Neue", Arial, sans-serif';
  return [fonts, similar, spare].filter(Boolean).join(", ");
}

const CLASS = "word";

/** Under the file's own styles: what Word does when a file says nothing. */
const BASE = `
.${CLASS}-wrapper { font: 10pt "Times New Roman", serif; letter-spacing: normal; color: black; }
.${CLASS} td { padding: 0 5.4pt; }
`;

/** Over the file's own styles. No shadow, and the frame around the pages is ours. */
const FRAME = `
.${CLASS}-wrapper { background: none; padding: 0; display: flex; flex-flow: column; align-items: center; gap: 20px; }
.${CLASS}-wrapper > section.${CLASS} { flex: none; margin: 0; background: white; box-shadow: none; }
.${CLASS} { user-select: text; -webkit-user-select: text; cursor: auto; line-height: normal; }
.${CLASS} a { cursor: pointer; }
.${CLASS} a[data-copied]::after { content: " (address copied)"; }
.${CLASS} p[class*="${CLASS}-num-"]::before { white-space: pre; tab-size: 36pt; }
.${CLASS} img[data-missing] { outline: 1px dashed currentColor; }
`;

/** The library writes style rules as text. These are its two mistakes in them. */
function repairStyles(css: string): string {
  return css
    .replace(/(font-family|--docx-\w+-font): ([^;]+);/g, (_, name: string, fonts: string) => `${name}: ${withSpareFonts(fonts)};`)
    // The style of a word must win against the style of its paragraph.
    .replace(/^span(\.[^\s,{]+)(?= \{)/gm, (_, name: string) => `span${name.repeat(4)}`);
}

type Style = Record<string, string> | string | undefined;

/** The library's own way to make an element, without style attributes in text form: the CSP blocks those. */
const h: typeof defaultOptions.h = (what) => {
  if (typeof what === "string" || what instanceof Node) return defaultOptions.h(what);
  const { style, ...rest } = what as typeof what & { style?: Style };
  const text = typeof style === "string";
  const fonts = !text && (style?.["font-family"] ?? style?.fontFamily);
  const made = defaultOptions.h({ ...rest, ...(text ? {} : { style }) } as typeof what);
  if (made instanceof HTMLElement || made instanceof SVGElement) {
    if (text) made.style.cssText = style as string;
    if (fonts) made.style.fontFamily = withSpareFonts(fonts);
  }
  return made;
};

const OPTIONS = {
  className: CLASS,
  h,
  // Fonts inside the file would need a hole in the CSP.
  ignoreFonts: true,
  // Page starts are set by wordXml.ts.
  ignoreLastRenderedPageBreak: false,
  // Whole web pages inside a document.
  renderAltChunks: false,
  // Real tab stops.
  experimental: true,
};

async function tidyFile(bytes: ArrayBuffer): Promise<{ zip: JSZip; numbers: string[] }> {
  const zip = await JSZip.loadAsync(bytes);
  let size = 0;
  for (const file of Object.values(zip.files)) size += (file as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
  if (size > MAX_UNPACKED) throw new Error("too large");

  const read = async (path: string): Promise<Document | null> => {
    const text = await zip.file(path)?.async("string");
    if (text === undefined) return null;
    const xml = new DOMParser().parseFromString(text.replace(/^\uFEFF/, ""), "application/xml");
    return xml.getElementsByTagName("parsererror").length > 0 ? null : xml;
  };
  const write = (path: string, xml: Document) => zip.file(path, new XMLSerializer().serializeToString(xml));

  // Nearly always word/document.xml, but the file decides.
  const links = await read("_rels/.rels");
  const target = [...(links?.getElementsByTagName("Relationship") ?? [])]
    .find((r) => /\/officeDocument$/.test(r.getAttribute("Type") ?? ""))
    ?.getAttribute("Target");
  const path = (target ?? "word/document.xml").replace(/^\//, "");
  const folder = path.slice(0, path.lastIndexOf("/") + 1);
  const main = await read(path);
  if (!main) throw new Error("no text");
  const styles = await read(`${folder}styles.xml`);
  const numbers = tidyDocument(main, styles);
  write(path, main);
  if (styles) write(`${folder}styles.xml`, styles);
  for (const name of Object.keys(zip.files)) {
    if (!name.startsWith(folder) || !/^(header|footer|footnotes|endnotes)\d*\.xml$/.test(name.slice(folder.length))) continue;
    const part = await read(name);
    if (!part) continue;
    tidyPart(part);
    write(name, part);
  }
  return { zip, numbers };
}

/** Each page gets its own number in place of the marks. */
function numberPages(pages: HTMLElement[], numbers: string[]) {
  pages.forEach((page, i) => {
    const number = (numbers.length === pages.length && numbers[i]) || String(i + 1);
    const walk = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const text = walk.currentNode as Text;
      if (text.data.includes(PAGE_MARK) || text.data.includes(PAGES_MARK)) {
        text.data = text.data.replaceAll(PAGE_MARK, number).replaceAll(PAGES_MARK, String(pages.length));
      }
    }
  });
}

export type WordFile = { pages: number; words: number; hasTabs: boolean };

/** Draws the file into `root`. Styles go in as style sheets, because the CSP blocks style tags. */
export async function drawWord(bytes: ArrayBuffer, root: ShadowRoot, signal: AbortSignal): Promise<WordFile> {
  const { zip, numbers } = await tidyFile(bytes);
  signal.throwIfAborted();
  const nodes = await renderDocument(await parseAsync(await zip.generateAsync({ type: "arraybuffer" }), OPTIONS), OPTIONS);
  signal.throwIfAborted();

  const css = nodes.filter((n) => n.nodeName === "STYLE").map((n) => repairStyles(n.textContent ?? ""));
  root.adoptedStyleSheets = [BASE, ...css, FRAME].map((text) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(text);
    return sheet;
  });
  const wrapper = nodes.find((n): n is HTMLElement => n instanceof HTMLElement && n.classList.contains(`${CLASS}-wrapper`));
  if (!wrapper) throw new Error("no pages");
  for (const image of wrapper.querySelectorAll("img")) {
    // Old vector pictures (EMF, WMF) and pictures that are only linked.
    const missing = () => {
      image.dataset.missing = "";
      image.alt = "Picture that cannot be shown";
    };
    if (image.complete && image.naturalWidth === 0) missing();
    image.addEventListener("error", missing);
  }
  const pages = [...wrapper.querySelectorAll<HTMLElement>(`section.${CLASS}`)];
  numberPages(pages, numbers);
  root.replaceChildren(wrapper);
  const words = pages.reduce(
    (sum, page) => sum + [...page.querySelectorAll(":scope > article p")].reduce((n, p) => n + countWords(p.textContent ?? ""), 0),
    0,
  );
  return { pages: pages.length, words, hasTabs: wrapper.querySelector(`.${CLASS}-tab-stop`) !== null };
}
