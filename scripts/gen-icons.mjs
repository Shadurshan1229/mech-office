// Draws the app icon (the MECH mark on orange, Figma 10:89) into src-tauri/icons/.
// Run on Windows after changing it: node scripts/gen-icons.mjs
// Uses Edge or Chrome as the drawing program.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
/** The MECH mark, 111.46 x 72, colourway "On Orange" (Figma 10:89). */
const mark = {
  tile: token("bg-signal"),
  letter: token("text-on-signal"),
  kana: token("text-primary"),
  m: "M75.7029 0H102.343V72H77.5543V29.7257L51.4286 61.92H50.1943L24.1714 29.7257V72H0V0H27.36L51.4286 31.3714L75.7029 0Z",
  me: "M109.821 10.5247C109.456 11.1231 108.962 12.2678 108.728 12.8922C107.739 15.4679 106.152 18.9021 103.993 21.7119C101.573 24.834 98.3732 28.1901 93.3259 30.9739L90.4381 28.3202C95.1731 26.0567 98.4252 23.1689 101.183 19.5786C103.238 16.8728 104.409 14.1931 105.32 11.5914C105.554 10.915 105.814 9.84827 105.944 9.19785L109.821 10.5247ZM95.5113 13.0483C98.087 14.6614 101.651 17.133 103.837 18.8501C106.621 21.0095 109.352 23.4551 111.46 25.6925L108.78 28.6844C106.516 26.0307 104.227 23.8973 101.469 21.6079C99.596 20.0469 96.552 17.7053 93.2739 15.7021L95.5113 13.0483Z",
  ka: "M101.729 41.1513C101.651 41.7757 101.573 42.8684 101.547 43.4928C101.261 53.8215 98.8155 59.1029 93.0657 63.1876L90.0218 60.742C91.1145 60.1436 92.4153 59.285 93.456 58.2184C96.8642 54.8362 98.061 50.4133 98.087 43.5449C98.087 42.9725 97.9829 41.7757 97.8789 41.1513H101.729ZM110.549 46.7449C110.471 47.1612 110.393 47.8116 110.393 48.0978C110.289 50.9336 109.951 58.1923 108.832 60.8461C108.286 62.1469 107.271 62.8493 105.502 62.8493C103.993 62.8493 102.458 62.7193 101.183 62.6152L100.767 59.155C102.068 59.3631 103.394 59.5192 104.435 59.5192C105.268 59.5192 105.632 59.233 105.892 58.5826C106.647 56.9435 107.011 51.7402 107.011 48.9304H94.3146C93.43 48.9304 91.973 48.9564 90.8803 49.0604V45.6262C91.973 45.7563 93.2999 45.8083 94.2885 45.8083H106.334C107.011 45.8083 107.687 45.7563 108.312 45.6262L110.549 46.7449Z",
};

const SMALL = [16, 20, 24, 32, 40];
const LARGE = [48, 64, 256];

/** Runs in the browser. `pad` is the empty margin that macOS icons have. */
function draw({ size, pad = 0 }, mark) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d");
  const side = size - 2 * pad;
  // The Japanese part cannot be read on a small icon. Without it, the M fills more of the tile.
  const small = side <= 64;
  const width = small ? 102.343 : 111.46;
  const scale = (side * (small ? 0.68 : 0.64)) / width;
  c.fillStyle = mark.tile;
  c.fillRect(pad, pad, side, side);
  const left = pad + (side - width * scale) / 2;
  const top = pad + (side - 72 * scale) / 2;
  c.translate(small ? Math.round(left) : left, small ? Math.round(top) : top);
  c.scale(scale, scale);
  c.fillStyle = mark.letter;
  c.fill(new Path2D(mark.m));
  if (!small) {
    c.fillStyle = mark.kana;
    c.fill(new Path2D(mark.me));
    c.fill(new Path2D(mark.ka));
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
    `<pre></pre><script>${draw}
    document.querySelector("pre").textContent = JSON.stringify(${JSON.stringify(jobs)}.map((j) => draw(j, ${JSON.stringify(mark)})));</script>`,
  );
  const browsers = [
    join(process.env["ProgramFiles(x86)"], "Microsoft/Edge/Application/msedge.exe"),
    join(process.env.ProgramFiles, "Google/Chrome/Application/chrome.exe"),
  ].filter(existsSync);
  let found;
  for (const [i, browser] of browsers.entries()) {
    // Edge exits without a word while it is being updated. Then the next one draws.
    const dom = execFileSync(
      browser,
      ["--headless", `--user-data-dir=${join(tmp, `profile${i}`)}`, "--virtual-time-budget=5000", "--dump-dom", pathToFileURL(page).href],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] },
    );
    found = dom.match(/<pre>(\[.*?\])<\/pre>/s)?.[1];
    if (found) break;
  }
  if (!found) throw new Error("No browser drew the icon.");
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
