import { describe, expect, it } from "vitest";
import {
  between, blockName, joinFormat, LAST_COLUMN, LAST_ROW, lostText, makeAxis, openFunction, parseBlock, pinned, references, sheetPrefix, shownNumber, splitFormat, suggestions,
  wantsReference, withMerges,
} from "./gridMath";

describe("makeAxis", () => {
  const axis = makeAxis(28, [[5, 6, 100], [2, 3, 0], [10, 10, 14]], LAST_ROW);

  it("knows where things start", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 10, 11].map(axis.start)).toEqual([0, 28, 28, 28, 56, 156, 256, 340, 354]);
    expect([1, 2, 4, 6, 10, 11].map(axis.size)).toEqual([28, 0, 28, 100, 14, 28]);
  });

  it("finds what is at a position, but nothing hidden", () => {
    expect([0, 27, 28, 56, 155, 156, 353, 354, -5].map(axis.at)).toEqual([1, 1, 4, 5, 5, 6, 10, 11, 1]);
    expect(axis.at(1e9)).toBe(LAST_ROW);
  });
});

describe("blocks", () => {
  it("reads and writes names", () => {
    for (const name of ["B7", "A1:C3", "C:D", "4:9", "XFD1048576"]) expect(blockName(parseBlock(name)!)).toBe(name);
    expect(blockName(parseBlock("$c$3:a1")!)).toBe("A1:C3");
    for (const wrong of ["", "A0", "XFE1", "A1048577", "hello", "A1:"]) expect(parseBlock(wrong)).toBeNull();
  });

  it("takes merged cells in as a whole", () => {
    const merges: [number, number, number, number][] = [[2, 2, 2, 2], [4, 3, 1, 3]];
    expect(withMerges(between({ row: 3, column: 3 }, { row: 4, column: 3 }), merges)).toEqual({ row: 2, column: 2, height: 3, width: 4 });
    const column = { row: 1, column: 2, height: LAST_ROW, width: 1 };
    expect(withMerges(column, merges)).toEqual(column);
  });
});

describe("formulas", () => {
  it("finds the cells they speak of", () => {
    const text = `=SUM(F2:F7)+$A$1*'My sheet'!B2&"C3"&LOG10(4)+Data!C:C`;
    expect(references(text).map((r) => [text.slice(r.from, r.to), r.sheet, blockName(r.block)])).toEqual([
      ["F2:F7", null, "F2:F7"],
      ["$A$1", null, "A1"],
      ["'My sheet'!B2", "My sheet", "B2"],
      ["Data!C:C", "Data", "C:C"],
    ]);
    expect(references("A1 is no formula")).toEqual([]);
  });

  it("knows when a click means a cell", () => {
    expect(wantsReference("=SUM(", 5)).toBe(true);
    expect(wantsReference("=A1+ ", 5)).toBe(true);
    expect(wantsReference("=A1", 3)).toBe(false);
    expect(wantsReference("1+", 2)).toBe(false);
  });

  it("suggests functions", () => {
    expect(suggestions("=1+sumi", 7)).toEqual({ from: 3, names: ["SUMIF", "SUMIFS"] });
    expect(suggestions('="su', 4)).toBeNull();
    expect(suggestions("su", 2)).toBeNull();
    expect(openFunction("=IF(SUM(A1:A2)>3,", 17)).toBe("IF");
    expect(openFunction("=IF(SUM(", 8)).toBe("SUM");
    expect(openFunction("=(1+", 4)).toBeNull();
  });

  it("pins references", () => {
    const steps = ["=1+B2"];
    for (let i = 0; i < 4; i++) steps.push(pinned(steps.at(-1)!, 4)!.text);
    expect(steps).toEqual(["=1+B2", "=1+$B$2", "=1+B$2", "=1+$B2", "=1+B2"]);
    expect(pinned("=Data!A1:B2*2", 8)).toEqual({ text: "=Data!$A$1:$B$2*2", caret: 15 });
    expect(pinned("=1+2", 4)).toBeNull();
  });

  it("writes names of sheets", () => {
    expect(["Data", "My sheet", "A1", "O'Neil"].map(sheetPrefix)).toEqual(["Data!", "'My sheet'!", "'A1'!", "'O''Neil'!"]);
  });
});

it("takes number formats apart", () => {
  for (const format of ["general", "#,##0.00", '"LKR" #,##0.00', "$#,##0", "yyyy-mm-dd", '0.0" kg"']) {
    const { currency, base } = splitFormat(format);
    expect(joinFormat(currency, base)).toBe(format);
  }
  expect(splitFormat("General").base).toBe("general");
  expect(joinFormat("USD", "0%")).toBe("$#,##0.00");
});

it("says what a copy will not have", () => {
  expect(lostText([])).toBeNull();
  expect(lostText(["charts", "pictures"])).toBe("Charts and pictures are not shown and will not be in the copy. Your file stays as it is.");
  expect(lostText(["charts", "macros", "comments"])).toMatch(/^Charts, macros and comments are/);
  expect(lostText(["values"])).toMatch(/^Only the values/);
});

it("shows sums without noise", () => {
  expect(shownNumber(0.1 + 0.2)).toBe("0.3");
  expect(shownNumber(1234567.5)).toBe("1,234,567.5");
  expect(LAST_COLUMN).toBe(parseBlock("XFD1")!.column);
});
