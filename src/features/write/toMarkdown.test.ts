// @vitest-environment jsdom
import JSZip from "jszip";
import { expect, it } from "vitest";
import { wordToHtml, wordToMarkdown } from "./toMarkdown";

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

const word = (body: string) => {
  const zip = new JSZip();
  zip.file("word/document.xml", `<w:document ${NS}><w:body>${body}</w:body></w:document>`);
  zip.file("word/styles.xml", `<w:styles ${NS}><w:style w:styleId="H2"><w:name w:val="heading 2"/></w:style></w:styles>`);
  zip.file(
    "word/numbering.xml",
    `<w:numbering ${NS}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
  );
  zip.file("word/_rels/document.xml.rels", '<Relationships><Relationship Id="a" Target="https://example.com/"/><Relationship Id="b" Target="javascript:alert(1)"/></Relationships>');
  return zip.generateAsync({ type: "uint8array" });
};
const p = (text: string, properties = "") => `<w:p><w:pPr>${properties}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
const item = (text: string, level: number) => p(text, `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="1"/></w:numPr>`);

it("keeps headings, and leaves out what tracked changes deleted", async () => {
  const text = await wordToMarkdown(await word(`${p("Plan", '<w:pStyle w:val="H2"/>')}<w:p><w:r><w:t>One</w:t></w:r><w:del><w:r><w:delText>gone</w:delText></w:r></w:del></w:p>`));
  expect(text.trim()).toBe("## Plan\n\nOne");
});

it("nests lists", async () => {
  expect(await wordToHtml(await word(item("a", 0) + item("b", 1) + item("c", 0)))).toBe("<ol><li>a<ul><li>b</li></ul></li><li>c</li></ol>");
});

it("keeps web links only, and escapes text", async () => {
  const link = (id: string) => `<w:p><w:hyperlink r:id="${id}"><w:r><w:t>x &lt;b&gt;</w:t></w:r></w:hyperlink></w:p>`;
  expect(await wordToHtml(await word(link("a") + link("b")))).toBe('<p><a href="https://example.com/">x &lt;b&gt;</a></p><p>x &lt;b&gt;</p>');
});

it("fills up the cells that a wide one covers", async () => {
  const wide = `<w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${p("wide")}</w:tc>`;
  const html = await wordToHtml(await word(`<w:tbl><w:tr>${wide}</w:tr><w:tr><w:tc>${p("1")}</w:tc><w:tc>${p("2")}</w:tc></w:tr></w:tbl>`));
  expect(html).toBe("<table><thead><tr><th>wide</th><th></th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>");
});
