// Writes the PDF fixtures used by the engine tests (docs/testing/TESTING.md).
// Hand-built PDFs, no personal content. Run: node scripts/gen-fixtures.mjs
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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

const A4 = { w: 595, h: 842 };
const many = (n) => Array.from({ length: n }, () => A4);
const write = (name, bytes) => {
  writeFileSync(join(out, name), bytes);
  console.log(`${name}  ${bytes.length} bytes`);
};

write("text-12p.pdf", pdf(many(12)));
write("text-50p.pdf", pdf(many(50)));
write("mixed-sizes.pdf", pdf([A4, { w: 842, h: 595 }, { ...A4, rotate: 90 }, { w: 300, h: 300 }]));
write("encrypted.pdf", pdf(many(1), { password: "fixture" }));
// Damaged beyond repair: valid header, then the file is cut off.
write("broken-xref.pdf", Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R\n"));
