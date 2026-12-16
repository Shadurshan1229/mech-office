import { describe, expect, it } from "vitest";
import { formatJson, splitLines } from "./codeText";

describe("splitLines", () => {
  it("closes and opens what goes over several lines", () => {
    expect(splitLines('a <span class="c">/* x\ny */</span> b')).toEqual(['a <span class="c">/* x</span>', '<span class="c">y */</span> b']);
  });
  it("keeps the order of nested parts", () => {
    expect(splitLines('<span class="a"><span class="b">1\n2</span>\n3</span>')).toEqual([
      '<span class="a"><span class="b">1</span></span>',
      '<span class="a"><span class="b">2</span></span>',
      '<span class="a">3</span>',
    ]);
  });
});

describe("formatJson", () => {
  it("indents without touching the values", () => {
    expect(formatJson('{"a":12345678901234567890,"b":["x, {y}",1.0],"c":{},"d":[ ]}')).toBe(
      '{\n  "a": 12345678901234567890,\n  "b": [\n    "x, {y}",\n    1.0\n  ],\n  "c": {},\n  "d": []\n}',
    );
  });
  it("leaves the same data", () => {
    const text = '{"q":"a \\" \\\\ ]","n":[[],[1,[true,null]]],"k":-1.5e-7}';
    expect(JSON.parse(formatJson(text)!)).toEqual(JSON.parse(text));
  });
  it("refuses what is not JSON", () => {
    expect(formatJson("{a:1}")).toBeNull();
    expect(formatJson("")).toBeNull();
  });
});
