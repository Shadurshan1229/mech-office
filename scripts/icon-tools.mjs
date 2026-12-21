// Shared by the icon scripts: drawing in Edge or Chrome, and packing .ico and .icns files.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** Runs `draw(job, extra)` in a browser for each job. It returns a data URL: a PNG, or raw pixels. */
export function drawInBrowser(draw, jobs, extra = null) {
  const tmp = mkdtempSync(join(tmpdir(), "mech-icons-"));
  try {
    const page = join(tmp, "icon.html");
    writeFileSync(
      page,
      `<pre></pre><script>${draw}
      Promise.all(${JSON.stringify(jobs).replaceAll("<", "\\u003c")}.map((j) => draw(j, ${JSON.stringify(extra)}))).then((all) => {
        document.querySelector("pre").textContent = JSON.stringify(all);
      });</script>`,
    );
    const browsers = [
      join(process.env["ProgramFiles(x86)"], "Microsoft/Edge/Application/msedge.exe"),
      join(process.env.ProgramFiles, "Google/Chrome/Application/chrome.exe"),
    ].filter(existsSync);
    for (const [i, browser] of browsers.entries()) {
      // Edge exits without a word while it is being updated. Then the next one draws.
      const dom = execFileSync(
        browser,
        ["--headless", `--user-data-dir=${join(tmp, `profile${i}`)}`, "--virtual-time-budget=5000", "--dump-dom", pathToFileURL(page).href],
        { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] },
      );
      const found = dom.match(/<pre>(\[.*?\])<\/pre>/s)?.[1];
      if (found) return JSON.parse(found).map((url) => Buffer.from(url.split(",")[1], "base64"));
    }
    throw new Error("No browser drew the icon.");
  } finally {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
}

/** An .ico with a drawing of its own for every size: `[{ size, png }]`. */
export function packIco(parts) {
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
  return Buffer.concat([head, ...parts.map((p) => p.png)]);
}

/** One colour channel in Apple's run-length code: up to 128 bytes as they are, or 3 to 130 times the same byte. */
function packChannel(bytes) {
  const out = [];
  let plain = [];
  const flush = () => {
    if (plain.length) out.push(plain.length - 1, ...plain);
    plain = [];
  };
  for (let i = 0; i < bytes.length; ) {
    let run = 1;
    while (run < 130 && bytes[i + run] === bytes[i]) run++;
    if (run >= 3) {
      flush();
      out.push(run + 125, bytes[i]);
      i += run;
    } else {
      plain.push(bytes[i++]);
      if (plain.length === 128) flush();
    }
  }
  flush();
  return Buffer.from(out);
}

/** Raw RGBA pixels as an ARGB part of an .icns, one channel after the other. */
export function packArgb(rgba) {
  const channel = (at) => packChannel(rgba.filter((_, i) => i % 4 === at));
  return Buffer.concat([Buffer.from("ARGB"), channel(3), channel(0), channel(1), channel(2)]);
}

/** An .icns, the same as iconutil makes on a Mac: `[{ type, data }]`. */
export function packIcns(parts) {
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.write(type, "latin1");
    head.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([head, data]);
  };
  return chunk("icns", Buffer.concat(parts.map(({ type, data }) => chunk(type, data))));
}
