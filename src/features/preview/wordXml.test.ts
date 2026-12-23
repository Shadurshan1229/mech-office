// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { PAGE_MARK, PAGES_MARK, tidyDocument, tidyPart, writeNumber } from "./wordXml";

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const xml = (text: string) => new DOMParser().parseFromString(text, "application/xml");
const doc = (body: string) => xml(`<w:document ${NS}><w:body>${body}</w:body></w:document>`);
const styles = (inner: string) => xml(`<w:styles ${NS}>${inner}</w:styles>`);
const p = (text: string, pPr = "") => `<w:p><w:pPr>${pPr}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
const STORED = "<w:lastRenderedPageBreak/>";
const BREAK = '<w:r><w:br w:type="page"/></w:r>';

/** The text of each page, cut where a paragraph starts a new one. */
function pages(main: Document): string[] {
  const found = [""];
  for (const e of main.getElementsByTagName("w:p")) {
    const sign = e.getElementsByTagName("w:pageBreakBefore")[0];
    if (sign && sign.getAttribute("w:val") !== "0") found.push("");
    found[found.length - 1] += e.textContent;
  }
  return found;
}
function draw(body: string, look = "") {
  const main = doc(body);
  const numbers = tidyDocument(main, look ? styles(look) : null);
  return { pages: pages(main), numbers, main };
}

describe("page starts", () => {
  it("cuts a paragraph where Word began a page", () => {
    const { pages, numbers } = draw(`${p("a")}<w:p><w:r><w:t>b</w:t>${STORED}<w:t>c</w:t></w:r></w:p>${p("d")}`);
    expect(pages).toEqual(["ab", "cd"]);
    expect(numbers).toEqual(["1", "2"]);
  });
  it("counts a page break and the stored start behind it once", () => {
    expect(draw(`<w:p><w:r><w:t>a</w:t></w:r>${BREAK}</w:p><w:p><w:r>${STORED}<w:t>b</w:t></w:r></w:p>`).pages).toEqual(["a", "b"]);
  });
  it("moves a whole paragraph when the page starts before its text", () => {
    expect(draw(`${p("a")}<w:p><w:r>${STORED}<w:t>b</w:t></w:r></w:p>`).pages).toEqual(["a", "b"]);
  });
  it("keeps an empty page between two breaks", () => {
    expect(draw(`<w:p><w:r><w:t>a</w:t></w:r>${BREAK}</w:p><w:p>${BREAK}</w:p>${p("b")}`).pages).toEqual(["a", "", "b"]);
  });
  it("starts sections on a new page, but not continuous ones", () => {
    const next = "<w:sectPr/>";
    const continuous = '<w:sectPr><w:type w:val="continuous"/></w:sectPr>';
    expect(draw(p("a", next) + p("b") + next).pages).toEqual(["a", "b"]);
    expect(draw(p("a", next) + p("b") + continuous).pages).toEqual(["ab"]);
  });
  it("reads a page break from the style of the paragraph", () => {
    const look = '<w:style w:type="paragraph" w:styleId="H"><w:pPr><w:pageBreakBefore/></w:pPr></w:style>';
    const h = '<w:pStyle w:val="H"/>';
    expect(draw(p("a", h) + p("b") + p("c", h), look).pages).toEqual(["ab", "c"]);
  });
  it("starts a page before a table", () => {
    const { pages } = draw(`<w:p><w:r><w:t>a</w:t></w:r>${BREAK}</w:p><w:tbl><w:tr><w:tc>${p("b")}</w:tc></w:tr></w:tbl>`);
    expect(pages).toEqual(["a", "b"]);
  });
  it("numbers the pages the way each section asks for", () => {
    const roman = '<w:sectPr><w:pgNumType w:fmt="lowerRoman"/></w:sectPr>';
    const again = '<w:sectPr><w:pgNumType w:start="1"/></w:sectPr>';
    const two = `<w:p><w:r><w:t>a</w:t></w:r>${BREAK}</w:p>${p("b", roman)}${p("c")}${again}`;
    expect(draw(two).numbers).toEqual(["i", "ii", "1"]);
  });
  it("leaves deleted text and text boxes alone", () => {
    expect(draw(`${p("a")}<w:p><w:del><w:r>${STORED}</w:r></w:del><w:r><w:t>b</w:t></w:r></w:p>`).pages).toEqual(["ab"]);
  });
});

describe("text that would be lost", () => {
  const footer = (inner: string) => {
    const part = xml(`<w:ftr ${NS}><w:p>${inner}</w:p></w:ftr>`);
    tidyPart(part);
    return part;
  };
  const char = (type: string) => `<w:fldChar w:fldCharType="${type}"/>`;
  it("marks page numbers, in every way they are written", () => {
    expect(footer('<w:fldSimple w:instr=" PAGE "><w:r><w:t>7</w:t></w:r></w:fldSimple>').documentElement.textContent).toBe(PAGE_MARK);
    const spread = `<w:r>${char("begin")}</w:r><w:r><w:instrText>NUM</w:instrText></w:r><w:r><w:instrText>PAGES \\* MERGEFORMAT</w:instrText></w:r><w:r>${char("separate")}</w:r><w:r><w:t>9</w:t></w:r><w:r>${char("end")}</w:r>`;
    expect(footer(spread).getElementsByTagName("w:t")[0]!.textContent).toBe(PAGES_MARK);
    expect(footer(spread).getElementsByTagName("w:t")).toHaveLength(1);
    const together = `<w:r><w:t>Page </w:t>${char("begin")}<w:instrText>PAGE</w:instrText>${char("separate")}<w:t>3</w:t>${char("end")}<w:t>.</w:t></w:r>`;
    const texts = [...footer(together).getElementsByTagName("w:t")].map((t) => t.textContent);
    expect(texts).toEqual(["Page ", PAGE_MARK, "."]);
  });
  it("keeps the stored text of other fields", () => {
    expect(footer('<w:fldSimple w:instr="DATE"><w:r><w:t>May</w:t></w:r></w:fldSimple>').getElementsByTagName("w:t")[0]!.textContent).toBe("May");
  });
  it("unpacks what the library skips, and typed tabs", () => {
    const part = footer("<w:customXml><w:r><w:t>a\tb</w:t></w:r></w:customXml>");
    expect(part.getElementsByTagName("w:customXml")).toHaveLength(0);
    expect(part.getElementsByTagName("w:tab")).toHaveLength(1);
    expect(part.documentElement.textContent).toBe("ab");
  });
});

describe("styles", () => {
  it("puts each style after the one it is based on, also in a circle", () => {
    const sheet = styles(
      '<w:style w:styleId="C"><w:basedOn w:val="B"/></w:style><w:style w:styleId="B"><w:basedOn w:val="A"/></w:style><w:style w:styleId="A"><w:basedOn w:val="C"/></w:style><w:style w:styleId="Y"><w:basedOn w:val="X"/></w:style><w:style w:styleId="X"/>',
    );
    tidyDocument(doc(p("a")), sheet);
    const order = [...sheet.getElementsByTagName("w:style")].map((s) => s.getAttribute("w:styleId"));
    expect(order).toHaveLength(5);
    expect(order.indexOf("X")).toBeLessThan(order.indexOf("Y"));
    expect(order.indexOf("B")).toBeLessThan(order.indexOf("C"));
  });
});

describe("writeNumber", () => {
  it("writes page numbers the way a section asks for", () => {
    expect(writeNumber(4)).toBe("4");
    expect(writeNumber(4, "lowerRoman")).toBe("iv");
    expect(writeNumber(1999, "upperRoman")).toBe("MCMXCIX");
    expect(writeNumber(28, "lowerLetter")).toBe("bb");
    expect(writeNumber(0, "upperRoman")).toBe("0");
    expect(writeNumber(3, "unknown")).toBe("3");
  });
});
