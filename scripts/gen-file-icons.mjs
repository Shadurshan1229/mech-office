// Draws one icon per file type into src-tauri/icons/files/ (ADR-018).
// The source is the "File Icon" set, exported from Figma (191:3930) as one SVG with outlined text.
// Run on Windows after changing it: node scripts/gen-file-icons.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { drawInBrowser, packIco } from "./icon-tools.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sheet = readFileSync(join(root, "design-system", "file-icons.svg"), "utf8");
const out = join(root, "src-tauri", "icons", "files");

/** Kinds that the app opens, in the order of the sheet. DOC is drawn too, but the app cannot open it. */
const KINDS = { PDF: 0, TXT: 2, MD: 3, XLS: 4, CSV: 5, PPT: 6, IMG: 7, FILE: 8 };
/** Where each drawing is in a row of the sheet. */
const DRAWINGS = { 256: [40, 40], 48: [336, 248], 32: [412, 264], 16: [472, 280] };
const ROW = 296;
/** Size in the .ico and the drawing it comes from. The small ones are drawn by hand, never scaled from 256. */
const SIZES = [
  [16, 16],
  [20, 16],
  [24, 32],
  [32, 32],
  [48, 48],
  [64, 48],
  [256, 256],
];

/** Runs in the browser. */
async function draw({ svg, size }) {
  const image = new Image();
  image.src = `data:image/svg+xml;base64,${btoa(svg)}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  canvas.getContext("2d").drawImage(image, 0, 0, size, size);
  return canvas.toDataURL("image/png");
}

const jobs = Object.entries(KINDS).flatMap(([kind, row]) =>
  SIZES.map(([size, from]) => {
    // Only the drawing itself: the sheet behind it would fill the corners.
    const group = sheet.match(new RegExp(`<g id="Style=Solid, Type=${kind}, Size=${from}">.*?</g>`, "s"))?.[0];
    if (!group) throw new Error(`No drawing for ${kind} ${from}`);
    const [x, y] = DRAWINGS[from];
    const box = `${x} ${y + row * ROW} ${from} ${from}`;
    return { size, kind, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${box}">${group}</svg>` };
  }),
);
const pngs = drawInBrowser(draw, jobs);

mkdirSync(out, { recursive: true });
for (const kind of Object.keys(KINDS)) {
  const parts = jobs.flatMap((job, i) => (job.kind === kind ? [{ size: job.size, png: pngs[i] }] : []));
  writeFileSync(join(out, `file-${kind.toLowerCase()}.ico`), packIco(parts));
}
console.log(`Wrote ${Object.keys(KINDS).length} file type icons to ${out}`);
