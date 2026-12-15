import { describe, expect, it } from "vitest";
import { folderOf, joinPath, mergedName, partName, safeName, toolName, withPdf } from "./outputName";
import { everyN, formatRanges, leftOut, nextRange, parseRanges, toggleCut } from "./splitRanges";

describe("split ranges", () => {
  it("cuts every N pages", () => {
    expect(formatRanges(everyN(12, 5))).toBe("1-5, 6-10, 11-12");
    expect(everyN(3, 1)).toHaveLength(3);
    expect(formatRanges(everyN(3, 99))).toBe("1-3");
    expect(everyN(3, 0)).toHaveLength(3);
  });

  it("adds and removes a cut", () => {
    const whole = [{ start: 1, end: 12 }];
    const once = toggleCut(whole, 4);
    expect(formatRanges(once)).toBe("1-4, 5-12");
    const twice = toggleCut(once, 9);
    expect(formatRanges(twice)).toBe("1-4, 5-9, 10-12");
    expect(formatRanges(toggleCut(twice, 4))).toBe("1-9, 10-12");
    expect(toggleCut(whole, 12)).toEqual(whole);
    // Ranges that do not touch are not joined.
    expect(formatRanges(toggleCut([{ start: 1, end: 3 }, { start: 5, end: 6 }], 3))).toBe("1-3, 5-6");
  });

  it("reads typed ranges", () => {
    expect(parseRanges("1-4, 5 - 9,12", 12)).toEqual([
      { start: 1, end: 4 },
      { start: 5, end: 9 },
      { start: 12, end: 12 },
    ]);
    expect(parseRanges(formatRanges(everyN(12, 5)), 12)).toEqual(everyN(12, 5));
    for (const bad of ["", "a", "1-", "0-3", "3-99", "5-2", "1-2-3"]) {
      expect(typeof parseRanges(bad, 12), bad).toBe("string");
    }
  });

  it("finds pages no file has", () => {
    expect(formatRanges(leftOut([{ start: 8, end: 9 }, { start: 2, end: 4 }], 12))).toBe("1, 5-7, 10-12");
    expect(leftOut(everyN(12, 5), 12)).toEqual([]);
    expect(nextRange([{ start: 1, end: 4 }], 12)).toEqual({ start: 5, end: 12 });
    expect(nextRange(everyN(12, 5), 12)).toEqual({ start: 12, end: 12 });
  });
});

describe("output names", () => {
  it("handles paths from both systems", () => {
    expect(folderOf("C:\\a\\b.pdf")).toBe("C:\\a");
    expect(folderOf("C:\\b.pdf")).toBe("C:\\");
    expect(folderOf("/Users/x/b.pdf")).toBe("/Users/x");
    expect(folderOf("/b.pdf")).toBe("/");
    expect(joinPath("C:\\", "b.pdf")).toBe("C:\\b.pdf");
    expect(joinPath("C:\\a", "b.pdf")).toBe("C:\\a\\b.pdf");
    expect(joinPath("/a", "b.pdf")).toBe("/a/b.pdf");
  });

  it("builds names", () => {
    expect(mergedName(["Q4 pack.pdf", "receipts.PDF"])).toBe("Q4 pack + receipts.pdf");
    expect(mergedName(["a.pdf", "b.pdf", "c.pdf", "d.pdf"])).toBe("a + 3 more.pdf");
    expect(toolName("Q4.pdf", " - {tool}", "organized")).toBe("Q4 - organized.pdf");
    expect(partName("{name}-part-{n}.pdf", "a/b.pdf", 2)).toBe("a-b-part-2.pdf");
    expect(safeName("a/b:c?")).toBe("a-b-c-");
    expect(withPdf(" x ")).toBe("x.pdf");
  });
});
