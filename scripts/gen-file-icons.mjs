// Draws one icon per file type: .ico into src-tauri/icons/files/, .icns into src-tauri/icons/files-mac/ (ADR-018).
// The source is the "File Icon" set, exported from Figma (191:3930) as one SVG with outlined text.
// Run on Windows after changing it: node scripts/gen-file-icons.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { drawInBrowser, packArgb, packIcns, packIco } from "./icon-tools.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sheet = readFileSync(join(root, "design-system", "file-icons.svg"), "utf8");
const icons = join(root, "src-tauri", "icons");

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
/** Part of the .icns, its size and the drawing it comes from. The first two hold raw pixels, as from iconutil: some versions of macOS draw a PNG there wrongly. */
const MAC_PARTS = [
  ["ic04", 16, 16, true],
  ["ic05", 32, 32, true],
  ["ic11", 32, 32], // 16@2x
  ["ic12", 64, 48], // 32@2x
  ["ic07", 128, 256],
  ["ic13", 256, 256], // 128@2x
  ["ic08", 256, 256],
  ["ic14", 512, 256], // 256@2x
  ["ic09", 512, 256],
  ["ic10", 1024, 256], // 512@2x
];

/** Runs in the browser. */
async function draw({ svg, size, raw }) {
  const image = new Image();
  image.src = `data:image/svg+xml;base64,${btoa(svg)}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d");
  c.drawImage(image, 0, 0, size, size);
  if (raw) {
    const pixels = c.getImageData(0, 0, size, size).data;
    return `data:,${btoa(Array.from(pixels, (b) => String.fromCharCode(b)).join(""))}`;
  }
  return canvas.toDataURL("image/png");
}

const PARTS = [
  ...SIZES.map(([size, from]) => ({ size, from })),
  ...MAC_PARTS.map(([type, size, from, raw]) => ({ type, size, from, raw })),
];
const jobs = Object.entries(KINDS).flatMap(([kind, row]) =>
  PARTS.map(({ from, ...part }) => {
    // Only the drawing itself: the sheet behind it would fill the corners.
    const group = sheet.match(new RegExp(`<g id="Style=Solid, Type=${kind}, Size=${from}">.*?</g>`, "s"))?.[0];
    if (!group) throw new Error(`No drawing for ${kind} ${from}`);
    const [x, y] = DRAWINGS[from];
    const box = `${x} ${y + row * ROW} ${from} ${from}`;
    const { size } = part;
    return { ...part, kind, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${box}">${group}</svg>` };
  }),
);
const drawn = drawInBrowser(draw, jobs);

// Two folders, because the installer for Windows takes the whole first one.
for (const folder of ["files", "files-mac"]) mkdirSync(join(icons, folder), { recursive: true });
for (const kind of Object.keys(KINDS)) {
  const parts = jobs.flatMap((job, i) => (job.kind === kind ? [{ ...job, data: drawn[i] }] : []));
  const name = `file-${kind.toLowerCase()}`;
  const ico = parts.filter((p) => !p.type).map(({ size, data }) => ({ size, png: data }));
  const icns = parts.filter((p) => p.type).map(({ type, raw, data }) => ({ type, data: raw ? packArgb(data) : data }));
  writeFileSync(join(icons, "files", `${name}.ico`), packIco(ico));
  writeFileSync(join(icons, "files-mac", `${name}.icns`), packIcns(icns));
}
console.log(`Wrote ${Object.keys(KINDS).length} file type icons to ${icons}`);
