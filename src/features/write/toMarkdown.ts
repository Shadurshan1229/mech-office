import JSZip from "jszip";
import { htmlToMarkdown } from "../markdown/fromHtml";

const kids = (e: Element | undefined, name?: string) => (e ? [...e.children].filter((c) => !name || c.localName === name) : []);
const kid = (e: Element | undefined, name: string) => kids(e, name)[0];
const val = (e: Element | undefined, name = "val") => e && [...e.attributes].find((a) => a.localName === name)?.value;
const isOn = (e: Element | undefined) => e !== undefined && !["0", "false", "off", "none"].includes(val(e) ?? "");
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const all = (doc: Document | null, name: string) => (doc ? [...doc.getElementsByTagNameNS("*", name)] : []);

/** Not in the text: what was deleted while changes were tracked, and codes of fields. */
const HIDDEN = new Set(["del", "moveFrom", "instrText", "delText", "pPr", "rPr", "sectPr", "tblPr", "tblGrid", "Fallback", "sdtPr", "sdtEndPr"]);

/** The content of a Word file as HTML with nothing but structure. */
export async function wordToHtml(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const read = async (path: string) => {
    const text = await zip.file(path)?.async("string");
    return text === undefined ? null : new DOMParser().parseFromString(text, "application/xml");
  };
  const relations = await read("_rels/.rels");
  const target = all(relations, "Relationship").find((r) => r.getAttribute("Type")?.endsWith("/officeDocument"))?.getAttribute("Target");
  const main = (target ?? "word/document.xml").replace(/^\//, "");
  const folder = main.slice(0, main.lastIndexOf("/") + 1);
  const [doc, styles, numbering, links] = await Promise.all([
    read(main),
    read(`${folder}styles.xml`),
    read(`${folder}numbering.xml`),
    read(`${folder}_rels/${main.slice(folder.length)}.rels`),
  ]);
  const address = new Map(all(links, "Relationship").map((r) => [r.getAttribute("Id"), r.getAttribute("Target") ?? ""]));
  const style = new Map(all(styles, "style").map((s) => [val(s, "styleId"), s]));
  const lists = new Map(all(numbering, "abstractNum").map((a) => [val(a, "abstractNumId"), a]));
  const numbers = new Map(all(numbering, "num").map((n) => [val(n, "numId"), lists.get(val(kid(n, "abstractNumId")))]));

  /** Looks at the paragraph first, then at its style and what that is based on. */
  const setting = <T>(p: Element, find: (properties: Element | undefined) => T | undefined): T | undefined => {
    const own = kid(p, "pPr");
    let found = find(own);
    let at = style.get(val(kid(own, "pStyle")));
    for (let i = 0; found === undefined && at && i < 12; i++) {
      found = find(kid(at, "pPr"));
      at = style.get(val(kid(at, "basedOn")));
    }
    return found;
  };
  const headingOf = (p: Element): number => {
    const named = /^heading (\d)$/i.exec(val(kid(style.get(val(kid(kid(p, "pPr"), "pStyle"))), "name")) ?? "")?.[1];
    if (named) return Number(named);
    if (val(kid(style.get(val(kid(kid(p, "pPr"), "pStyle"))), "name"))?.toLowerCase() === "title") return 1;
    const level = Number(setting(p, (x) => val(kid(x, "outlineLvl"))) ?? 9);
    return level < 6 ? level + 1 : 0;
  };
  const listOf = (p: Element) => {
    const id = setting(p, (x) => val(kid(kid(x, "numPr"), "numId")));
    if (!id || id === "0") return null;
    const level = Number(setting(p, (x) => val(kid(kid(x, "numPr"), "ilvl"))) ?? 0);
    const format = val(kid(kids(numbers.get(id), "lvl").find((l) => val(l, "ilvl") === String(level)), "numFmt"));
    return { level, tag: format === "bullet" || format === "none" || !format ? "ul" : "ol" };
  };

  const inline = (e: Element, plain: boolean): string =>
    kids(e)
      .map((c) => {
        if (HIDDEN.has(c.localName)) return "";
        if (c.localName === "t") return escape(c.textContent);
        if (c.localName === "tab") return " ";
        if (c.localName === "br" || c.localName === "cr") return ["page", "column"].includes(val(c, "type") ?? "") ? "" : "<br>";
        if (c.localName === "noBreakHyphen") return "-";
        if (c.localName === "txbxContent") return "";
        const inner = inline(c, plain);
        if (c.localName === "hyperlink") {
          const to = address.get(val(c, "id") ?? null);
          return to && /^(https?|mailto):/i.test(to) ? `<a href="${escape(to)}">${inner}</a>` : inner;
        }
        if (c.localName !== "r" || plain || !inner.trim()) return inner;
        const look = kid(c, "rPr");
        return (["b:strong", "i:em", "strike:del"] as const).reduce((text, pair) => {
          const [name, tag] = pair.split(":") as [string, string];
          return isOn(kid(look, name)) ? `<${tag}>${text}</${tag}>` : text;
        }, inner);
      })
      .join("");
  /** Neighbours with the same look are one piece of text. */
  const joined = (p: Element, plain: boolean) => inline(p, plain).replace(/<\/(strong|em|del)><\1>/g, "").replace(/<\/(strong|em|del)><\1>/g, "");

  const blocks = (parent: Element): string => {
    let html = "";
    const open: string[] = [];
    const closeTo = (depth: number) => {
      while (open.length > depth) html += `</li></${open.pop()}>`;
    };
    for (const e of kids(parent)) {
      if (e.localName === "p") {
        const heading = headingOf(e);
        const text = joined(e, heading > 0);
        const list = heading ? null : listOf(e);
        if (list && text.trim()) {
          closeTo(list.level + 1);
          if (open.length === list.level + 1 && open.at(-1) !== list.tag) closeTo(list.level);
          else if (open.length === list.level + 1) html += "</li>";
          while (open.length < list.level + 1) {
            html += `<${list.tag}>${open.length < list.level ? "<li>" : ""}`;
            open.push(list.tag);
          }
          html += `<li>${text}`;
          continue;
        }
        closeTo(0);
        if (text.trim()) html += heading ? `<h${heading}>${text}</h${heading}>` : `<p>${text}</p>`;
      } else if (e.localName === "tbl") {
        closeTo(0);
        const rows = kids(e, "tr").map((row) => kids(row, "tc").flatMap((cell) => {
          const text = kids(cell, "p").map((p) => joined(p, false)).filter(Boolean).join("<br>");
          // Markdown has no wide cells, so the rest of one stays empty.
          const span = Number(val(kid(kid(cell, "tcPr"), "gridSpan")) ?? 1);
          return [text, ...Array.from({ length: Math.min(span, 60) - 1 }, () => "")];
        }));
        const line = (cells: string[], tag: string) => `<tr>${cells.map((c) => `<${tag}>${c}</${tag}>`).join("")}</tr>`;
        if (rows.length) html += `<table><thead>${line(rows[0]!, "th")}</thead><tbody>${rows.slice(1).map((r) => line(r, "td")).join("")}</tbody></table>`;
      } else if (e.localName === "sdt") {
        closeTo(0);
        html += blocks(kid(e, "sdtContent") ?? e);
      } else if (e.localName === "ins" || e.localName === "customXml") {
        html += blocks(e);
      }
    }
    closeTo(0);
    return html;
  };
  const body = all(doc, "body")[0];
  return body ? blocks(body) : "";
}

/** Headings, lists, tables, links and emphasis. Pictures and colours have no place in Markdown text. */
export const wordToMarkdown = async (bytes: Uint8Array): Promise<string> => htmlToMarkdown(await wordToHtml(bytes));
