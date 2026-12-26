// Writes the PDF fixtures used by the engine tests (docs/testing/TESTING.md).
// Hand-built PDFs, no personal content. Run: node scripts/gen-fixtures.mjs
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "src-tauri", "tests", "fixtures");
mkdirSync(out, { recursive: true });

const md5 = (b) => createHash("md5").update(b).digest();
function rc4(key, data) {
  const s = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
  }
  const res = Buffer.alloc(data.length);
  for (let n = 0, i = 0, j = 0; n < data.length; n++) {
    i = (i + 1) & 255;
    j = (j + s[i]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
    res[n] = data[n] ^ s[(s[i] + s[j]) & 255];
  }
  return res;
}
const PAD = Buffer.from("28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A", "hex");
const padded = (pw) => Buffer.concat([Buffer.from(pw, "latin1"), PAD]).subarray(0, 32);

/** pages: [{ w, h, rotate }]. password: 40-bit RC4 user password (PDF 1.4 standard handler). */
function pdf(pages, { password } = {}) {
  const id = md5(Buffer.from("mech-office-fixture"));
  let key = null;
  let encrypt = "";
  if (password) {
    const O = rc4(md5(padded("owner")).subarray(0, 5), padded(password));
    const P = -4;
    const p = Buffer.alloc(4);
    p.writeInt32LE(P);
    key = md5(Buffer.concat([padded(password), O, p, id])).subarray(0, 5);
    const U = rc4(key, PAD);
    encrypt = `<< /Filter /Standard /V 1 /R 2 /O <${O.toString("hex")}> /U <${U.toString("hex")}> /P ${P} >>`;
  }
  const objs = [];
  const n = pages.length;
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[2] = `<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] >>`;
  objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  pages.forEach(({ w, h, rotate = 0 }, i) => {
    const num = 4 + i * 2;
    const lines = Array.from(
      { length: 24 },
      (_, l) => `(Line ${l + 1} of page ${i + 1}. Plain fixture text for tests.) Tj T*`,
    );
    let body = Buffer.from(
      `BT /F1 28 Tf 56 ${h - 80} Td (Page ${i + 1}) Tj ET\n` +
        `BT /F1 11 Tf 16 TL 56 ${h - 120} Td ${lines.join("\n")} ET\n` +
        `1 0.36 0.14 rg 56 48 120 8 re f\n`,
    );
    if (key) {
      const c = num + 1;
      const salt = Buffer.from([c & 255, (c >> 8) & 255, (c >> 16) & 255, 0, 0]);
      body = rc4(md5(Buffer.concat([key, salt])).subarray(0, 10), body);
    }
    objs[num] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Rotate ${rotate} ` +
      `/Resources << /Font << /F1 3 0 R >> >> /Contents ${num + 1} 0 R >>`;
    objs[num + 1] = Buffer.concat([
      Buffer.from(`<< /Length ${body.length} >>\nstream\n`),
      body,
      Buffer.from("\nendstream"),
    ]);
  });
  if (encrypt) objs.push(encrypt);
  return assemble(objs, id, Boolean(encrypt));
}

/** Writes numbered objects, the xref table and the trailer. Object 1 is the catalog. */
function assemble(objs, id, encrypt) {
  const parts = [Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1")];
  const offsets = [0];
  let pos = parts[0].length;
  for (let i = 1; i < objs.length; i++) {
    const b = Buffer.concat([Buffer.from(`${i} 0 obj\n`), Buffer.from(objs[i]), Buffer.from("\nendobj\n")]);
    offsets[i] = pos;
    pos += b.length;
    parts.push(b);
  }
  const xref = offsets
    .slice(1)
    .map((o) => `${String(o).padStart(10, "0")} 00000 n \n`)
    .join("");
  const enc = encrypt ? ` /Encrypt ${objs.length - 1} 0 R` : "";
  const hex = id.toString("hex");
  parts.push(
    Buffer.from(
      `xref\n0 ${objs.length}\n0000000000 65535 f \n${xref}` +
        `trailer\n<< /Size ${objs.length} /Root 1 0 R /ID [<${hex}> <${hex}>]${enc} >>\n` +
        `startxref\n${pos}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(parts);
}

/**
 * Four pages with everything a merge can break: attributes inherited from a nested page tree,
 * bookmarks, named and direct link targets, a web link, form fields and an attachment.
 */
function forms() {
  const stream = (dict, body) => `<< ${dict} /Length ${body.length} >>\nstream\n${body}\nendstream`;
  const objs = [];
  objs[1] =
    "<< /Type /Catalog /Pages 2 0 R /Outlines 20 0 R /Lang (en) " +
    "/Names << /Dests << /Names [(three) [8 0 R /XYZ 0 800 0]] >> /EmbeddedFiles << /Names [(note.txt) 60 0 R] >> >> " +
    "/AcroForm << /Fields [40 0 R 43 0 R] /DR << /Font << /Helv 3 0 R >> >> /DA (/Helv 12 Tf 0 g) >> >>";
  objs[2] =
    "<< /Type /Pages /Count 4 /Kids [4 0 R 5 0 R] /MediaBox [0 0 595 842] " +
    "/Resources << /Font << /F1 3 0 R >> >> >>";
  objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  objs[4] = "<< /Type /Pages /Parent 2 0 R /Count 2 /Kids [6 0 R 7 0 R] /Rotate 90 >>";
  objs[5] = "<< /Type /Pages /Parent 2 0 R /Count 2 /Kids [8 0 R 9 0 R] >>";
  const annots = ["50 0 R 51 0 R", "40 0 R", "52 0 R 44 0 R", "45 0 R"];
  for (let i = 0; i < 4; i++) {
    objs[6 + i] =
      `<< /Type /Page /Parent ${i < 2 ? 4 : 5} 0 R /Contents ${10 + i} 0 R /Annots [${annots[i]}] >>`;
    objs[10 + i] = stream("", `BT /F1 28 Tf 56 762 Td (Page ${i + 1}) Tj ET 1 0.36 0.14 rg 56 48 ${60 * (i + 1)} 8 re f`);
  }
  objs[20] = "<< /Type /Outlines /First 21 0 R /Last 23 0 R /Count 3 >>";
  objs[21] = "<< /Title (One) /Parent 20 0 R /Next 23 0 R /First 22 0 R /Last 22 0 R /Count 1 /Dest [6 0 R /Fit] >>";
  objs[22] = "<< /Title (Three) /Parent 21 0 R /Dest (three) >>";
  objs[23] = "<< /Title (Four) /Parent 20 0 R /Prev 21 0 R /A << /S /GoTo /D [9 0 R /Fit] >> >>";
  const field = (rect) => `/Type /Annot /Subtype /Widget /F 4 /Rect [${rect}] /MK << /BC [0] >>`;
  objs[40] = `<< ${field("56 600 256 624")} /FT /Tx /T (name) /V (Sample) /P 7 0 R >>`;
  objs[43] = "<< /FT /Tx /T (total) /V (42) /Kids [44 0 R 45 0 R] >>";
  objs[44] = `<< ${field("56 500 156 524")} /Parent 43 0 R /P 8 0 R >>`;
  objs[45] = `<< ${field("56 500 156 524")} /Parent 43 0 R /P 9 0 R >>`;
  const link = (rect, target) => `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${rect}] ${target} >>`;
  objs[50] = link("56 700 156 720", "/Dest [9 0 R /Fit]");
  objs[51] = link("56 660 156 680", "/A << /S /URI /URI (https://example.com/) >>");
  objs[52] = link("56 700 156 720", "/Dest (three)");
  objs[60] = "<< /Type /Filespec /F (note.txt) /UF (note.txt) /EF << /F 61 0 R >> >>";
  objs[61] = stream("/Type /EmbeddedFile", "fixture attachment");
  return assemble(
    Array.from(objs, (o) => o ?? "null"),
    md5(Buffer.from("mech-office-forms")),
    false,
  );
}

/** One page: a web link over its text, a link to a program, and addresses that are only text. */
function links() {
  const lines = [
    "https://example.com/covered",
    "See https://example.com/plain?a=1, or www.example.org.",
    "Mail (hello@example.com) for more. Not a link: me@home",
    "Opens a program",
  ];
  const body = `BT /F1 12 Tf 40 TL 56 740 Td ${lines.map((l) => `(${l.replace(/[()]/g, "\\$&")}) Tj T*`).join("\n")} ET`;
  const link = (rect, target) => `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${rect}] /A ${target} >>`;
  return assemble(
    [
      null,
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Count 1 /Kids [4 0 R] >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R /Annots [6 0 R 7 0 R] >>",
      `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
      link("50 732 230 756", "<< /S /URI /URI (https://example.com/covered) >>"),
      link("50 612 230 636", "<< /S /URI /URI (file:///C:/Windows/System32/calc.exe) >>"),
    ],
    md5(Buffer.from("mech-office-links")),
    false,
  );
}

const A4 = { w: 595, h: 842 };
const many = (n) => Array.from({ length: n }, () => A4);
const write = (name, bytes) => {
  writeFileSync(join(out, name), bytes);
  console.log(`${name}  ${bytes.length} bytes`);
};

write("text-12p.pdf", pdf(many(12)));
write("text-50p.pdf", pdf(many(50)));
write("mixed-sizes.pdf", pdf([A4, { w: 842, h: 595 }, { ...A4, rotate: 90 }, { w: 300, h: 300 }]));
write("forms.pdf", forms());
write("links.pdf", links());
write("encrypted.pdf", pdf(many(1), { password: "fixture" }));
// Damaged beyond repair: valid header, then the file is cut off.
write("broken-xref.pdf", Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R\n"));

// --- book.xlsx: a small workbook for MECH Office Preview ---
const zip = (files) => {
  const parts = [];
  const index = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const body = Buffer.from(text);
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0);
    head.writeUInt32LE(crc32(body), 10);
    head.writeUInt32LE(body.length, 14);
    head.writeUInt32LE(body.length, 18);
    head.writeUInt16LE(name.length, 22);
    parts.push(Buffer.from("PK\x03\x04"), head, Buffer.from(name), body);
    const entry = Buffer.alloc(16);
    entry.writeUInt32LE(offset, 12);
    index.push(Buffer.from("PK\x01\x02"), Buffer.from([20, 0]), head, entry.subarray(2), Buffer.from(name));
    offset += 30 + name.length + body.length;
  }
  const list = Buffer.concat(index);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(Object.keys(files).length, 4);
  end.writeUInt16LE(Object.keys(files).length, 6);
  end.writeUInt32LE(list.length, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...parts, list, Buffer.from("PK\x05\x06"), end]);
};
const xml = (body) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${body}`;
const MAIN_NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml";
const text = (ref, value, style = 0) => `<c r="${ref}" s="${style}" t="inlineStr"><is><t>${value}</t></is></c>`;
const cell = (ref, value, style = 0, type = "n") => `<c r="${ref}" s="${style}" t="${type}"><v>${value}</v></c>`;
const sheet = (rows) => xml(`<worksheet ${MAIN_NS}><sheetData>${rows.map(([n, cells]) => `<row r="${n}">${cells}</row>`).join("")}</sheetData></worksheet>`);
const names = ["Sales", "Hidden", "Sparse"];
writeFileSync(
  join(out, "book.xlsx"),
  zip({
    "[Content_Types].xml": xml(
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${TYPE}.worksheet+xml"/>`).join("")}</Types>`,
    ),
    "_rels/.rels": xml(
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    "xl/workbook.xml": xml(
      `<workbook ${MAIN_NS} xmlns:r="${REL}"><sheets>${names.map((name, i) => `<sheet name="${name}" sheetId="${i + 1}"${name === "Hidden" ? ' state="hidden"' : ""} r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": xml(
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId9" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    ),
    "xl/styles.xml": xml(
      `<styleSheet ${MAIN_NS}><numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts><fonts count="2"><font><sz val="11"/></font><font><b/><sz val="11"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0"/><xf numFmtId="0" fontId="1" applyFont="1"/><xf numFmtId="4" fontId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" applyNumberFormat="1"/><xf numFmtId="15" fontId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`,
    ),
    "xl/worksheets/sheet1.xml": sheet([
      [1, ["Item", "Price", "Share", "Date", "Ok"].map((t, i) => text(`${"ABCDE"[i]}1`, t, 1)).join("")],
      [2, text("A2", "Pens") + cell("B2", 1234.5, 2) + cell("C2", 0.256, 3) + cell("D2", 46372, 4) + cell("E2", 1, 0, "b")],
      [3, text("A3", "Paper &amp; ink") + cell("B3", -7, 2) + cell("C3", 0, 3) + cell("D3", 46027, 4) + cell("E3", 0, 0, "b")],
    ]),
    "xl/worksheets/sheet2.xml": sheet([[1, text("A1", "secret")]]),
    "xl/worksheets/sheet3.xml": sheet([[2, text("B2", "near")], [4, text("C4", "far")]]),
  }),
);
