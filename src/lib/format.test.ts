import { describe, expect, it } from "vitest";
import { fileName, formatAge, formatBytes, formatPageSize, pagesLabel } from "./format";

describe("formatBytes", () => {
  it("matches the launcher examples", () => {
    expect(formatBytes(920_000)).toBe("920 KB");
    expect(formatBytes(4_800_000)).toBe("4.8 MB");
    expect(formatBytes(18_200_000)).toBe("18.2 MB");
    expect(formatBytes(61_400_000)).toBe("61.4 MB");
  });
});

describe("formatAge", () => {
  const now = new Date("2026-12-14T12:00:00Z");
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
  const H = 3_600_000;
  it("uses short units", () => {
    expect(formatAge(ago(2 * H), now)).toBe("2H");
    expect(formatAge(ago(26 * H), now)).toBe("YESTERDAY");
    expect(formatAge(ago(3 * 24 * H), now)).toBe("3D");
    expect(formatAge(ago(8 * 24 * H), now)).toBe("1W");
  });
});

describe("file and page labels", () => {
  it("reads names from both path styles", () => {
    expect(fileName("D:\\Studio\\Q4 pack.pdf")).toBe("Q4 pack.pdf");
    expect(fileName("/Users/a/Q4 pack.pdf")).toBe("Q4 pack.pdf");
  });
  it("labels pages and sizes", () => {
    expect(pagesLabel(1)).toBe("1 PAGE");
    expect(pagesLabel(12)).toBe("12 PAGES");
    expect(formatPageSize([595, 842])).toBe("210 x 297 mm");
  });
});
