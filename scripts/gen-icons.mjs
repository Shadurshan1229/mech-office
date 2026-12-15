// Draws the app icon (MECH OS "Key" style, Figma 72:5104) into src-tauri/icons/.
// Run on Windows after changing it: node scripts/gen-icons.mjs
// Uses Edge, which every Windows 11 has, as the drawing program.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const icons = join(root, "src-tauri", "icons");
const tokens = readFileSync(join(root, "design-system", "tokens.css"), "utf8");
/** Light value: the first one in the file. An icon cannot follow the theme. */
const token = (name) => {
  const value = tokens.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`))?.[1];
  if (!value) throw new Error(`No colour for --${name}`);
  return value;
};
const colors = {
  surface: token("bg-raised"),
  border: token("border-strong"),
  glyph: token("text-primary"),
  code: token("text-secondary"),
  led: token("bg-signal"),
};
const font = readFileSync(
  join(root, "node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2"),
).toString("base64");

const SMALL = [16, 20, 24, 32, 40];
const LARGE = [48, 64, 256];

/** Runs in the browser. `pad` is the empty margin that macOS icons have. */
function draw({ size, pad = 0 }, colors) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d");
  const side = size - 2 * pad;
  const u = side / 64; // the design is 64 px wide
  const small = side <= 40;
  c.translate(pad, pad);
  const line = Math.max(1, Math.round(u));
  c.fillStyle = colors.border;
  c.fillRect(0, 0, side, side);
  c.fillStyle = colors.surface;
  c.fillRect(line, line, side - 2 * line, side - 2 * line);

  const box = small ? side * 0.66 : 28 * u;
  const top = small ? (side - box) / 2 + side * 0.04 : 15 * u;
  c.save();
  c.translate((side - box) / 2, top);
  c.scale(box / 24, box / 24);
  c.strokeStyle = colors.glyph;
  c.lineWidth = (small ? Math.max(1.4, side * 0.055) : 1.5 * u) / (box / 24);
  c.lineCap = "square";
  c.lineJoin = "miter";
  // Lucide "type"
  c.stroke(new Path2D("M12 4v16M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2M9 20h6"));
  c.restore();

  c.fillStyle = colors.led;
  const led = small ? [Math.max(3, Math.round(side / 7)), Math.max(2, Math.round(side / 14))] : [8 * u, 4 * u];
  const gap = small ? line + 1 : 7 * u;
  c.fillRect(side - gap - led[0], small ? gap : 7 * u, led[0], led[1]);

  if (!small) {
    c.fillStyle = colors.code;
    c.font = `${9 * u}px Key`;
    c.letterSpacing = `${1.08 * u}px`;
    c.textBaseline = "alphabetic";
    c.fillText("PDF", 6 * u, 58.5 * u);
  }
  return canvas.toDataURL("image/png");
}

const jobs = [
  ...[...SMALL, ...LARGE].map((size) => ({ size })),
  { size: 1024 }, // Windows and everything that fills its square
  { size: 1024, pad: 100 }, // macOS
];
const tmp = mkdtempSync(join(tmpdir(), "mech-icons-"));
try {
  const page = join(tmp, "icon.html");
  writeFileSync(
    page,
    `<style>@font-face{font-family:Key;src:url(data:font/woff2;base64,${font})}</style><pre></pre><script>${draw}
    document.fonts.load("20px Key").then(() => {
      document.querySelector("pre").textContent = JSON.stringify(${JSON.stringify(jobs)}.map((j) => draw(j, ${JSON.stringify(colors)})));
    });</script>`,
  );
  const dom = execFileSync(
    join(process.env["ProgramFiles(x86)"], "Microsoft/Edge/Application/msedge.exe"),
    ["--headless", `--user-data-dir=${join(tmp, "profile")}`, "--virtual-time-budget=5000", "--dump-dom", pathToFileURL(page).href],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] },
  );
  const found = dom.match(/<pre>(\[.*?\])<\/pre>/s)?.[1];
  if (!found) throw new Error("Edge drew nothing.");
  const pngs = JSON.parse(found).map((url) => Buffer.from(url.split(",")[1], "base64"));

  // The .ico has a drawing of its own for every size, instead of one picture scaled down.
  const parts = jobs.slice(0, -2).map(({ size }, i) => ({ size, png: pngs[i] }));
  const head = Buffer.alloc(6 + 16 * parts.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(parts.length, 4);
  let offset = head.length;
  parts.forEach(({ size, png }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size % 256, at);
    head.writeUInt8(size % 256, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(png.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  writeFileSync(join(icons, "icon.ico"), Buffer.concat([head, ...parts.map((p) => p.png)]));
  writeFileSync(join(icons, "32x32.png"), parts.find((p) => p.size === 32).png);
  writeFileSync(join(icons, "icon.png"), pngs.at(-2));

  // Tauri's own tool packs the .icns and the remaining sizes.
  const pack = (png, name, files) => {
    const source = join(tmp, `${name}.png`);
    const out = join(tmp, name);
    writeFileSync(source, png);
    execFileSync(process.execPath, [join(root, "node_modules/@tauri-apps/cli/tauri.js"), "icon", source, "-o", out], { stdio: "ignore" });
    for (const file of files) copyFileSync(join(out, file), join(icons, file));
  };
  pack(pngs.at(-1), "mac", ["icon.icns"]);
  pack(pngs.at(-2), "win", ["128x128.png", "128x128@2x.png"]);
  console.log(`Wrote the app icon to ${icons}`);
} finally {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
