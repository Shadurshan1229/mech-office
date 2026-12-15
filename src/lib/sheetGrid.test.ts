import { describe, expect, it } from "vitest";
import { blocks, columnAt, columnEdges, columnName } from "./sheetGrid";

describe("spreadsheet grid", () => {
  it("names columns like Excel", () => {
    expect([0, 25, 26, 51, 52, 701, 702, 16383].map(columnName)).toEqual(["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA", "XFD"]);
  });

  it("finds the column at a position", () => {
    const edges = columnEdges([1, 10, 500]);
    expect(edges).toHaveLength(4);
    expect(columnAt(edges, 0)).toBe(0);
    expect(columnAt(edges, edges[1]! - 1)).toBe(0);
    expect(columnAt(edges, edges[1]!)).toBe(1);
    expect(columnAt(edges, 1e9)).toBe(2);
    expect(columnAt(columnEdges([]), 50)).toBe(0);
  });

  it("covers a range with blocks", () => {
    expect(blocks(0, 99, 100)).toEqual([0]);
    expect(blocks(95, 205, 100)).toEqual([0, 1, 2]);
  });
});
