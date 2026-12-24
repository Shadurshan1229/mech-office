import type { Lost } from "./grid";
import { columnName } from "./sheetGrid";

/** Sizes, names and formulas of Grid. Rows and columns count from 1. */

export const LAST_ROW = 1_048_576;
export const LAST_COLUMN = 16_384;
export const CELL_H = 28;
export const CELL_W = 90;

/** Positions along the rows or the columns. Most have the standard size, `runs` are the others. */
export type Axis = {
  /** Where one starts, in pixels. */
  start: (index: number) => number;
  size: (index: number) => number;
  /** The one at a position. Never outside 1 to `last`. */
  at: (position: number) => number;
};

export function makeAxis(standard: number, runs: [number, number, number][], last: number): Axis {
  const sorted = [...runs].sort((a, b) => a[0] - b[0]);
  // How far everything behind a run is moved.
  const moved: number[] = [];
  let sum = 0;
  for (const [from, to, size] of sorted) {
    moved.push(sum);
    sum += (to - from + 1) * (size - standard);
  }
  /** The last run that starts at or before `index`. */
  const runAt = (index: number) => {
    let low = -1;
    let high = sorted.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (sorted[middle]![0] <= index) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  const start = (index: number) => {
    const i = runAt(index);
    const plain = (index - 1) * standard;
    if (i < 0) return plain;
    const [from, to, size] = sorted[i]!;
    return plain + moved[i]! + (Math.min(index, to + 1) - from) * (size - standard);
  };
  const size = (index: number) => {
    const run = sorted[runAt(index)];
    return run && index <= run[1] ? run[2] : standard;
  };
  const at = (position: number) => {
    let low = 1;
    let high = last;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (start(middle) <= position) low = middle;
      else high = middle - 1;
    }
    // Hidden ones have the same position as the next one that is there.
    while (low > 1 && size(low) === 0) low--;
    return low;
  };
  return { start, size, at };
}

export type Cell = { row: number; column: number };
export type Block = Cell & { height: number; width: number };

export const cellName = ({ row, column }: Cell): string => `${columnName(column - 1)}${row}`;

export function blockName(b: Block): string {
  if (b.height === LAST_ROW) return `${columnName(b.column - 1)}:${columnName(b.column + b.width - 2)}`;
  if (b.width === LAST_COLUMN) return `${b.row}:${b.row + b.height - 1}`;
  const first = cellName(b);
  return b.height === 1 && b.width === 1 ? first : `${first}:${cellName({ row: b.row + b.height - 1, column: b.column + b.width - 1 })}`;
}

export function columnNumber(name: string): number {
  let n = 0;
  for (const letter of name.toUpperCase()) n = n * 26 + letter.charCodeAt(0) - 64;
  return n;
}

/** The block from one corner to the other. */
export function between(a: Cell, b: Cell): Block {
  const row = Math.min(a.row, b.row);
  const column = Math.min(a.column, b.column);
  return { row, column, height: Math.abs(a.row - b.row) + 1, width: Math.abs(a.column - b.column) + 1 };
}

export const meets = (a: Block, b: Block): boolean =>
  a.row < b.row + b.height && b.row < a.row + a.height && a.column < b.column + b.width && b.column < a.column + a.width;

export const holds = (a: Block, c: Cell): boolean => meets(a, { ...c, height: 1, width: 1 });

const joined = (a: Block, b: Block): Block =>
  between(
    { row: Math.min(a.row, b.row), column: Math.min(a.column, b.column) },
    { row: Math.max(a.row + a.height, b.row + b.height) - 1, column: Math.max(a.column + a.width, b.column + b.width) - 1 },
  );

export const mergeBlock = ([row, column, height, width]: [number, number, number, number]): Block => ({ row, column, height, width });

/** Merged cells are in a selection as a whole. Whole rows and columns cut through them. */
export function withMerges(block: Block, merges: [number, number, number, number][]): Block {
  if (block.height === LAST_ROW || block.width === LAST_COLUMN) return block;
  let grown = block;
  for (let again = true; again; ) {
    again = false;
    for (const merge of merges) {
      const m = mergeBlock(merge);
      if (!meets(grown, m)) continue;
      const next = joined(grown, m);
      if (next.height !== grown.height || next.width !== grown.width) {
        grown = next;
        again = true;
      }
    }
  }
  return grown;
}

/** "b7", "A1:C3", "C:D" or "4:9" as somebody types it into the name box. */
export function parseBlock(text: string): Block | null {
  const t = text.trim().replaceAll("$", "");
  const cells = /^([a-z]{1,3})(\d{1,7})(?::([a-z]{1,3})(\d{1,7}))?$/i.exec(t);
  const columns = /^([a-z]{1,3}):([a-z]{1,3})$/i.exec(t);
  const rows = /^(\d{1,7}):(\d{1,7})$/.exec(t);
  let block: Block | null = null;
  if (cells) {
    const first = { row: Number(cells[2]), column: columnNumber(cells[1]!) };
    block = between(first, cells[3] ? { row: Number(cells[4]), column: columnNumber(cells[3]) } : first);
  } else if (columns) block = between({ row: 1, column: columnNumber(columns[1]!) }, { row: LAST_ROW, column: columnNumber(columns[2]!) });
  else if (rows) block = between({ row: Number(rows[1]), column: 1 }, { row: Number(rows[2]), column: LAST_COLUMN });
  if (!block || block.row < 1 || block.row + block.height - 1 > LAST_ROW || block.column + block.width - 1 > LAST_COLUMN) return null;
  return block;
}

/** F4: from B2 to $B$2, B$2, $B2 and back, for the cells at the caret. */
export function pinned(text: string, caret: number): { text: string; caret: number } | null {
  const at = references(text).find((r) => r.from <= caret && caret <= r.to);
  if (!at) return null;
  const whole = text.slice(at.from, at.to);
  const cut = whole.lastIndexOf("!") + 1;
  const next = whole.slice(cut).replace(/(\$?)([A-Za-z]{1,3})(\$?)(\d+)/g, (_, c: string, column: string, r: string, row: string) => {
    const [a, b] = c ? (r ? ["", "$"] : ["", ""]) : r ? ["$", ""] : ["$", "$"];
    return a + column + b + row;
  });
  const head = text.slice(0, at.from) + whole.slice(0, cut) + next;
  return { text: head + text.slice(at.to), caret: head.length };
}

export type Reference = { from: number; to: number; sheet: string | null; block: Block };

/** The cells that a formula speaks of, with their place in the text. */
export function references(formula: string): Reference[] {
  if (!formula.startsWith("=")) return [];
  const found: Reference[] = [];
  // Texts in quotes first, so that nothing inside them counts. Then names of sheets, then cells.
  const pattern = /"(?:[^"]|"")*"|((?:'(?:[^']|'')+'|[\p{L}_][\p{L}\p{N}_.]*)!)?(\$?[A-Z]{1,3}\$?\d{1,7}(?::\$?[A-Z]{1,3}\$?\d{1,7})?|\$?[A-Z]{1,3}:\$?[A-Z]{1,3}|\$?\d{1,7}:\$?\d{1,7})(?![\p{L}\p{N}_(.!])/giu;
  for (const match of formula.matchAll(pattern)) {
    const [all, sheet, cells] = match;
    if (!cells) continue;
    const before = formula[match.index - 1] ?? "";
    const block = /[\p{L}\p{N}_.]/u.test(before) ? null : parseBlock(cells);
    if (!block) continue;
    const name = sheet?.slice(0, -1).replace(/^'|'$/g, "").replaceAll("''", "'") ?? null;
    found.push({ from: match.index, to: match.index + all.length, sheet: name, block });
  }
  return found;
}

/** True where a formula needs a cell next, so that a click can give it. */
export const wantsReference = (text: string, caret: number): boolean => text.startsWith("=") && /[=+\-*/^&<>(,;:]\s*$/.test(text.slice(0, caret));

/** Name of a sheet as a formula needs it. */
export const sheetPrefix = (name: string): string => (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(name) && !parseBlock(name) ? `${name}!` : `'${name.replaceAll("'", "''")}'!`);

/** The functions people use most, for the list while typing. The engine knows about 300 more. */
export const FUNCTIONS: Record<string, string> = {
  ABS: "number", AND: "test1, test2, …", AVERAGE: "range", AVERAGEIF: "range, criteria, average range", CONCAT: "text1, text2, …", COUNT: "range",
  COUNTA: "range", COUNTBLANK: "range", COUNTIF: "range, criteria", COUNTIFS: "range1, criteria1, …", DATE: "year, month, day", DAY: "date",
  EOMONTH: "date, months", FILTER: "array, include, if empty", FIND: "text, within, start", HLOOKUP: "value, table, row, approximate", IF: "test, then, otherwise",
  IFERROR: "value, if error", IFS: "test1, value1, …", INDEX: "range, row, column", INT: "number", LEFT: "text, count", LEN: "text", LOWER: "text",
  MATCH: "value, range, type", MAX: "range", MEDIAN: "range", MID: "text, start, count", MIN: "range", MOD: "number, divisor", MONTH: "date",
  NOT: "test", NOW: "", OR: "test1, test2, …", PMT: "rate, periods, amount", PRODUCT: "range", RANK: "number, range, order", RIGHT: "text, count",
  ROUND: "number, digits", ROUNDDOWN: "number, digits", ROUNDUP: "number, digits", SORT: "array, column, order", SUBSTITUTE: "text, old, new",
  SUM: "range", SUMIF: "range, criteria, sum range", SUMIFS: "sum range, range1, criteria1, …", SUMPRODUCT: "array1, array2, …", TEXT: "value, format",
  TODAY: "", TRIM: "text", UNIQUE: "array", UPPER: "text", VALUE: "text", VLOOKUP: "value, table, column, approximate", WEEKDAY: "date, type",
  XLOOKUP: "value, lookup range, result range, if missing", YEAR: "date",
};

/** Functions that start with the word at the caret, and where the word starts. */
export function suggestions(text: string, caret: number): { from: number; names: string[] } | null {
  if (!text.startsWith("=")) return null;
  const before = text.slice(0, caret);
  const word = /(?<=[=+\-*/^&<>(,;:\s])[A-Za-z]{1,12}$/.exec(before);
  if (!word || (before.match(/"/g)?.length ?? 0) % 2 === 1) return null;
  const names = Object.keys(FUNCTIONS)
    .filter((name) => name.startsWith(word[0].toUpperCase()))
    // The short ones are the common ones: SUM before SUBSTITUTE.
    .sort((a, b) => a.length - b.length);
  return names.length ? { from: word.index, names: names.slice(0, 8) } : null;
}

/** The function whose brackets the caret is in. */
export function openFunction(text: string, caret: number): string | null {
  if (!text.startsWith("=")) return null;
  let depth = 0;
  for (let i = caret - 1; i > 0; i--) {
    if (text[i] === ")") depth++;
    else if (text[i] === "(" && --depth < 0) {
      const name = /[A-Z.]+$/i.exec(text.slice(0, i))?.[0]?.toUpperCase();
      return name && name in FUNCTIONS ? name : null;
    }
  }
  return null;
}

export const CURRENCIES = [
  { code: "", label: "No currency", before: "" },
  { code: "LKR", label: "LKR", before: '"LKR" ' },
  { code: "USD", label: "USD $", before: "$" },
  { code: "EUR", label: "EUR €", before: '"€"' },
  { code: "GBP", label: "GBP £", before: '"£"' },
  { code: "INR", label: "INR ₹", before: '"₹"' },
];

export const FORMATS = [
  { value: "general", label: "General" },
  { value: "#,##0", label: "#,##0" },
  { value: "#,##0.00", label: "#,##0.00" },
  { value: "0", label: "0" },
  { value: "0.00", label: "0.00" },
  { value: "0%", label: "0%" },
  { value: "0.00%", label: "0.00%" },
  { value: "yyyy-mm-dd", label: "yyyy-mm-dd" },
  { value: "dd/mm/yyyy", label: "dd/mm/yyyy" },
  { value: "d mmm yyyy", label: "d mmm yyyy" },
  { value: "hh:mm", label: "hh:mm" },
  { value: "@", label: "Text" },
];

/** Takes a number format apart into a currency and the rest. */
export function splitFormat(format: string): { currency: string; base: string } {
  const base = format.toLowerCase() === "general" ? "general" : format;
  for (const { code, before } of CURRENCIES) {
    if (code && base.startsWith(before)) return { currency: code, base: base.slice(before.length) };
  }
  return { currency: "", base };
}

/** Puts it together again. A currency needs a format of numbers. */
export function joinFormat(currency: string, base: string): string {
  const before = CURRENCIES.find((c) => c.code === currency)?.before ?? "";
  if (!before) return base;
  return before + (/^[#0,.]+$/.test(base) ? base : "#,##0.00");
}

const NAMES: Record<Exclude<Lost, "values">, string> = {
  charts: "charts",
  pictures: "pictures",
  pivots: "pivot tables",
  macros: "macros",
  comments: "comments",
  tables: "table styles",
  slicers: "slicers",
  links: "links to other workbooks",
  shapes: "shapes",
  validation: "rules for input",
  filters: "filters",
  protection: "sheet protection",
  sparklines: "sparklines",
};

/** One sentence about what a saved copy will not have. */
export function lostText(lost: Lost[]): string | null {
  if (lost.length === 0) return null;
  if (lost.includes("values")) return "Only the values of this file came in, without its formulas and colours. Your file stays as it is.";
  const names = lost.map((l) => NAMES[l as Exclude<Lost, "values">]);
  const list = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${list[0]!.toUpperCase()}${list.slice(1)} are not shown and will not be in the copy. Your file stays as it is.`;
}

const plain = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });
/** Sums of decimals carry tiny errors, which nobody wants to read. */
export const shownNumber = (n: number): string => plain.format(Number(n.toPrecision(14)));

/** 0 is black, 1 is white. */
export function brightness(color: string): number {
  const n = parseInt(color.slice(1), 16);
  return ((n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) / 255;
}
