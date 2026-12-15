/** Split logic. Pages are 1-based and both ends are included, as shown to the user. */

export type Range = { start: number; end: number };

/** Files of `n` pages each; the last one takes what is left. */
export function everyN(pageCount: number, n: number): Range[] {
  const size = Math.max(1, Math.floor(n));
  const ranges: Range[] = [];
  for (let start = 1; start <= pageCount; start += size) {
    ranges.push({ start, end: Math.min(start + size - 1, pageCount) });
  }
  return ranges;
}

/** Cuts after `page`, or undoes the cut that is already there. */
export function toggleCut(ranges: Range[], page: number): Range[] {
  return ranges.flatMap((r, i) => {
    const next = ranges[i + 1];
    const previous = ranges[i - 1];
    if (r.end === page && next?.start === page + 1) return [{ start: r.start, end: next.end }];
    if (r.start === page + 1 && previous?.end === page) return [];
    if (r.start <= page && page < r.end) {
      return [
        { start: r.start, end: page },
        { start: page + 1, end: r.end },
      ];
    }
    return [r];
  });
}

export const formatRanges = (ranges: Range[]): string =>
  ranges.map((r) => (r.start === r.end ? `${r.start}` : `${r.start}-${r.end}`)).join(", ");

/** Reads "1-4, 5-9, 12". Returns the ranges, or what is wrong with the text. */
export function parseRanges(text: string, pageCount: number): Range[] | string {
  const parts = text.split(/[,;]/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return "Type at least one range, like 1-4.";
  const ranges: Range[] = [];
  for (const part of parts) {
    const match = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(part);
    if (!match) return `"${part}" is not a page range.`;
    const start = Number(match[1]);
    const end = Number(match[2] ?? match[1]);
    if (start < 1 || end < 1 || start > pageCount || end > pageCount) return `"${part}" is outside pages 1-${pageCount}.`;
    if (start > end) return `"${part}" runs backwards.`;
    ranges.push({ start, end });
  }
  return ranges;
}

/** The range a new row starts with: the first pages no file has yet, else the last page. */
export function nextRange(ranges: Range[], pageCount: number): Range {
  return leftOut(ranges, pageCount)[0] ?? { start: pageCount, end: pageCount };
}

/** Pages that end up in no file. */
export function leftOut(ranges: Range[], pageCount: number): Range[] {
  const gaps: Range[] = [];
  let next = 1;
  for (const r of [...ranges].sort((a, b) => a.start - b.start)) {
    if (r.start > next) gaps.push({ start: next, end: r.start - 1 });
    next = Math.max(next, r.end + 1);
  }
  if (next <= pageCount) gaps.push({ start: next, end: pageCount });
  return gaps;
}
