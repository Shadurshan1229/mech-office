/**
 * Puts a Word file into a form that `docx-preview` draws correctly (ADR-019).
 * The library drops some text without a word, repeats the stored page number on every page,
 * and starts new pages in the wrong places. All of that is set right here, before it reads the file.
 */

const NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

/** Stand for the page number and the number of pages until the pages are drawn. */
export const PAGE_MARK = "\uE0F0";
export const PAGES_MARK = "\uE0F1";

const elements = (parent: Element, ...names: string[]): Element[] =>
  [...parent.children].filter((e) => names.length === 0 || names.includes(e.localName));
const child = (parent: Element | undefined, name: string) => parent && elements(parent, name)[0];
const all = (root: Document | Element, name: string): Element[] => [...root.getElementsByTagNameNS("*", name)];
/** Attributes are found by their local name: files use different prefixes. */
const attr = (e: Element | undefined, name: string): string | undefined =>
  e && [...e.attributes].find((a) => a.localName === name)?.value;
/** Like closest(), which does not find names with a prefix in every engine. */
function above(e: Element, name: string): Element | null {
  let at = e.parentElement;
  while (at && at.localName !== name) at = at.parentElement;
  return at;
}
const isOn = (e: Element | undefined) => e !== undefined && !["0", "false", "off"].includes(attr(e, "val") ?? "");

function make(near: Element, name: string, values: Record<string, string> = {}): Element {
  const e = near.ownerDocument.createElementNS(NS, `w:${name}`);
  for (const [key, value] of Object.entries(values)) e.setAttributeNS(NS, `w:${key}`, value);
  return e;
}

const unwrap = (e: Element) => e.replaceWith(...e.childNodes);

/** The library skips what is inside these, with the text. */
const WRAPPERS = ["moveTo", "customXml", "dir", "bdo"];

function properties(paragraph: Element): Element {
  const found = child(paragraph, "pPr");
  if (found) return found;
  const made = make(paragraph, "pPr");
  paragraph.prepend(made);
  return made;
}

/** A new setting goes first: in Word's order, section and change marks come last. */
function set(paragraph: Element, name: string, values: Record<string, string> = {}) {
  const pPr = properties(paragraph);
  const found = child(pPr, name);
  if (!found) return pPr.prepend(make(pPr, name, values));
  for (const old of [...found.attributes]) if (old.localName in values || name === "pageBreakBefore") found.removeAttributeNode(old);
  for (const [key, value] of Object.entries(values)) found.setAttributeNS(NS, `w:${key}`, value);
}

/** One run may hold a whole field. The library drops a run with a part of a field in it, so each part gets its own. */
function splitFieldRuns(root: Element) {
  for (const run of all(root, "r")) {
    const parts = elements(run).filter((e) => e.localName !== "rPr");
    if (parts.length < 2 || !parts.some((e) => e.localName === "fldChar" || e.localName === "instrText")) continue;
    const look = child(run, "rPr");
    for (const part of parts) {
      const own = run.cloneNode(false) as Element;
      if (look) own.append(look.cloneNode(true));
      own.append(part);
      run.before(own);
    }
    run.remove();
  }
}

function markFor(instruction: string): string | null {
  const name = instruction.trim().split(/\s+/)[0]?.toUpperCase();
  return name === "PAGE" ? PAGE_MARK : name === "NUMPAGES" ? PAGES_MARK : null;
}

function textRun(near: Element, text: string, look?: Element): Element {
  const run = make(near, "r");
  if (look) run.append(look.cloneNode(true));
  const t = make(near, "t");
  t.textContent = text;
  run.append(t);
  return run;
}

/** Page numbers become marks, other fields keep the text that Word stored. */
function settleFields(root: Element) {
  splitFieldRuns(root);
  for (const field of all(root, "fldSimple")) {
    const mark = markFor(attr(field, "instr") ?? "");
    if (mark) field.replaceWith(textRun(field, mark, child(child(field, "r"), "rPr")));
    else unwrap(field);
  }
  type Field = { instruction: string; result: Element[] | null };
  const open: Field[] = [];
  for (const run of all(root, "r")) {
    const mark = child(run, "fldChar");
    const kind = attr(mark, "fldCharType");
    const field = open.at(-1);
    if (kind === "begin") open.push({ instruction: "", result: null });
    else if (kind === "separate" && field) field.result = [];
    else if (kind === "end" && field) {
      open.pop();
      const page = markFor(field.instruction);
      if (!page) continue;
      const look = child(field.result?.[0], "rPr") ?? child(run, "rPr");
      field.result?.forEach((r) => r.remove());
      run.before(textRun(run, page, look));
    } else if (field && !field.result) field.instruction += child(run, "instrText")?.textContent ?? "";
    else field?.result?.push(run);
  }
}

/** Newer files say "start" and "end". The library knows only "left" and "right" here. */
function nameSides(root: Element) {
  for (const holder of ["tblCellMar", "tcMar", "tblBorders", "tcBorders"].flatMap((name) => all(root, name))) {
    for (const [from, to] of [["start", "left"], ["end", "right"]] as const) {
      const side = child(holder, from);
      if (!side || child(holder, to)) continue;
      side.replaceWith(make(side, to, Object.fromEntries([...side.attributes].map((a) => [a.localName, a.value]))));
    }
  }
}

type Styles = {
  /** A setting of a paragraph, from itself or from its style. */
  setting: (paragraph: Element, name: string) => Element | undefined;
  name: (paragraph: Element) => string;
};

/** Reads the styles, and puts each one after the style it is based on: the library reads them only once, in order. */
function readStyles(styles: Document | null): Styles {
  const byId = new Map<string, Element>();
  let normal = "";
  for (const style of styles ? all(styles, "style") : []) {
    const id = attr(style, "styleId");
    if (!id) continue;
    byId.set(id, style);
    if (attr(style, "type") === "paragraph" && ["1", "true", "on"].includes(attr(style, "default") ?? "")) normal = id;
  }
  const line = (id: string): Element[] => {
    const found: Element[] = [];
    for (let at = byId.get(id); at && !found.includes(at); at = byId.get(attr(child(at, "basedOn"), "val") ?? "")) found.push(at);
    return found;
  };
  const placed = new Set<Element>();
  for (const id of byId.keys()) {
    for (const style of line(id).reverse()) {
      if (placed.has(style)) continue;
      placed.add(style);
      style.parentNode!.append(style);
    }
  }
  const name = (paragraph: Element) => attr(child(child(paragraph, "pPr"), "pStyle"), "val") ?? normal;
  const setting = (paragraph: Element, wanted: string) =>
    child(child(paragraph, "pPr"), wanted) ??
    line(name(paragraph))
      .map((style) => child(child(style, "pPr"), wanted))
      .find(Boolean);
  return { setting, name };
}

/** "No space between paragraphs of the same style": the usual setting of lists. */
function closeUp(root: Element, styles: Styles) {
  for (const paragraph of all(root, "p")) {
    const next = paragraph.nextElementSibling;
    if (next?.localName !== "p" || styles.name(paragraph) !== styles.name(next)) continue;
    if (isOn(styles.setting(paragraph, "contextualSpacing"))) set(paragraph, "spacing", { after: "0", afterAutospacing: "0" });
    if (isOn(styles.setting(next, "contextualSpacing"))) set(next, "spacing", { before: "0", beforeAutospacing: "0" });
  }
}

const SEEN = new Set(["t", "tab", "drawing", "pict", "object", "sym", "oMath", "cr"]);
const showsSomething = (e: Element) => (SEEN.has(e.localName) && e.localName !== "t") || (e.localName === "t" && e.textContent !== "");

/** Paragraphs and tables on the page itself, also from inside content controls. */
function blocks(body: Element): Element[] {
  return elements(body).flatMap((e) =>
    e.localName === "sdt" ? blocks(child(e, "sdtContent") ?? e) : e.localName === "p" || e.localName === "tbl" ? [e] : [],
  );
}

const ROMAN: [string, number][] = [["m", 1000], ["cm", 900], ["d", 500], ["cd", 400], ["c", 100], ["xc", 90], ["l", 50], ["xl", 40], ["x", 10], ["ix", 9], ["v", 5], ["iv", 4], ["i", 1]];

/** A page number the way the section writes it. */
export function writeNumber(value: number, format = "decimal"): string {
  if (value > 0 && value < 4000 && /^(lower|upper)Roman$/.test(format)) {
    let rest = value;
    let text = "";
    for (const [letters, worth] of ROMAN) for (; rest >= worth; rest -= worth) text += letters;
    return format === "lowerRoman" ? text : text.toUpperCase();
  }
  if (value > 0 && /^(lower|upper)Letter$/.test(format)) {
    const text = String.fromCharCode(97 + ((value - 1) % 26)).repeat(Math.ceil(value / 26));
    return format === "lowerLetter" ? text : text.toUpperCase();
  }
  return String(value);
}

/**
 * Word stores where its pages began when it saved the file. Every page start becomes the one sign that the
 * library handles well: "page break before" on a paragraph. Returns the number of each page.
 */
function startPages(body: Element, styles: Styles): string[] {
  const sections = [...blocks(body).flatMap((b) => child(child(b, "pPr"), "sectPr") ?? []), ...elements(body, "sectPr")];
  const numbers: string[] = [];
  let section = 0;
  let last = 0;
  let sectionBegins = true;
  /** Nothing is on the page yet, so a stored page start here is the one that was just counted. */
  let fresh = true;
  /** The next paragraph or table starts a page. */
  let waiting = false;

  const count = () => {
    const type = child(sections[section], "pgNumType");
    const start = attr(type, "start");
    last = sectionBegins && start !== undefined ? Number(start) || 0 : last + 1;
    sectionBegins = false;
    numbers.push(writeNumber(last, attr(type, "fmt")));
  };
  const start = (block: Element) => {
    if (block.localName === "p") set(block, "pageBreakBefore");
    else {
      // A table cannot start a page by itself.
      const line = make(block, "p");
      block.before(line);
      set(line, "spacing", { before: "0", after: "0", line: "20", lineRule: "exact" });
      set(line, "pageBreakBefore");
    }
    count();
    fresh = true;
    waiting = false;
  };
  count();

  const todo = blocks(body);
  const first = todo[0];
  for (let block = todo.shift(); block; block = todo.shift()) {
    const asked = block.localName === "p" && block !== first && isOn(styles.setting(block, "pageBreakBefore"));
    if (waiting || asked) start(block);
    else child(child(block, "pPr"), "pageBreakBefore")?.remove();
    if (block.localName === "tbl") {
      fresh = false;
      continue;
    }
    let empty = true;
    let rest: Element | null = null;
    for (const part of parts(block)) {
      const stored = part.localName === "lastRenderedPageBreak";
      if (!stored && !(part.localName === "br" && attr(part, "type") === "page")) {
        if (showsSomething(part)) fresh = empty = false;
        continue;
      }
      if (stored && (fresh || empty)) {
        if (!fresh) start(block);
        part.remove();
        continue;
      }
      rest = splitAt(block, part);
      part.remove();
      waiting = true;
      break;
    }
    if (rest) {
      todo.unshift(rest);
      continue;
    }
    const ended = child(child(block, "pPr"), "sectPr");
    if (ended && sections[section] === ended) {
      section++;
      sectionBegins = true;
      if (!["continuous", "nextColumn"].includes(attr(child(sections[section], "type"), "val") ?? "nextPage")) waiting = true;
    }
  }
  return numbers;
}

/** What the runs of a paragraph hold, in order. Text boxes have paragraphs of their own, deleted text is not shown. */
const parts = (paragraph: Element): Element[] =>
  all(paragraph, "r")
    .filter((run) => above(run, "p") === paragraph && !above(run, "del"))
    .flatMap((run) => elements(run));

/** Moves what follows `part` into a paragraph of its own. Null when nothing follows. */
function splitAt(paragraph: Element, part: Element): Element | null {
  const run = part.parentElement!;
  const after = (e: Element) => {
    const found: Element[] = [];
    for (let next = e.nextElementSibling; next; next = next.nextElementSibling) found.push(next);
    return found;
  };
  // A run inside a link or a content control stays whole: only what follows that moves.
  const top = run.parentElement === paragraph ? run : [...paragraph.children].find((e) => e.contains(run))!;
  const later = after(top);
  const inside = top === run ? after(part) : [];
  if (![...later, ...inside].some((e) => showsSomething(e) || [...e.getElementsByTagName("*")].some(showsSomething))) return null;

  const rest = paragraph.cloneNode(false) as Element;
  const pPr = child(paragraph, "pPr");
  if (pPr) {
    rest.append(pPr.cloneNode(true));
    const ends = child(pPr, "sectPr");
    if (ends) child(child(rest, "pPr"), "sectPr")!.replaceWith(ends);
    set(rest, "pageBreakBefore", { val: "0" });
    // It goes on in the middle of a paragraph: no second number, no indented first line.
    const none = make(rest, "numPr");
    none.append(make(rest, "ilvl", { val: "0" }), make(rest, "numId", { val: "0" }));
    child(properties(rest), "numPr")?.remove();
    properties(rest).prepend(none);
    set(rest, "ind", { firstLine: "0", hanging: "0" });
  }
  if (inside.length > 0) {
    const half = run.cloneNode(false) as Element;
    const look = child(run, "rPr");
    if (look) half.append(look.cloneNode(true));
    half.append(...inside);
    rest.append(half);
  }
  rest.append(...later);
  paragraph.after(rest);
  return rest;
}

/** The main text and the styles, changed in place. Returns the number of each page. */
export function tidyDocument(main: Document, styles: Document | null): string[] {
  const known = readStyles(styles);
  tidyPart(main);
  if (styles) nameSides(styles.documentElement);
  closeUp(main.documentElement, known);
  const body = child(main.documentElement, "body");
  const numbers = body ? startPages(body, known) : [];
  // Every page start is on its paragraph now. In a style, it would count twice.
  if (styles) all(styles, "pageBreakBefore").forEach((e) => e.remove());
  return numbers;
}

/** A tab typed into the text is a tab like any other. */
function splitTabs(root: Element) {
  for (const t of all(root, "t")) {
    const pieces = (t.textContent ?? "").split("\t");
    if (pieces.length < 2) continue;
    const parts = pieces.flatMap((piece, i) => {
      const text = make(t, "t");
      text.textContent = piece;
      return [...(i > 0 ? [make(t, "tab")] : []), ...(piece ? [text] : [])];
    });
    t.replaceWith(...parts);
  }
}

/** Headers, footers and notes. */
export function tidyPart(part: Document) {
  const root = part.documentElement;
  for (const name of WRAPPERS) for (const e of all(root, name)) unwrap(e);
  settleFields(root);
  splitTabs(root);
  nameSides(root);
}
