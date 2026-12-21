// Shared by the icon scripts: drawing in Edge or Chrome, and packing .ico files.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** Runs `draw(job, extra)` in a browser for each job. It returns a PNG as a data URL. */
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
