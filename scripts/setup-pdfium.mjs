// Fetches the PDFium dynamic library for this OS into src-tauri/resources/pdfium/.
// Run once per machine: npm run setup:pdfium
// Dev-time only. The app itself only goes online to look for updates (ADR-012).
// The version must match the pdfium-render crate's target build (feature pdfium_8179).
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "8179";
const BUILDS = {
  win32: {
    asset: "pdfium-win-x64.tgz",
    sha256: "836a77c9053f624839c66010cddea7b675628a36b8831d2330178bb169d241b6",
    lib: ["bin", "pdfium.dll"],
  },
  darwin: {
    asset: "pdfium-mac-univ.tgz",
    sha256: "7512d05e5efdb977f00148b9325ebd788ec936a84751cb945c7135c6a2525383",
    lib: ["lib", "libpdfium.dylib"],
  },
};

const build = BUILDS[process.platform];
if (!build) {
  console.error(`No PDFium build configured for ${process.platform}.`);
  process.exit(1);
}

const outDir = join(dirname(fileURLToPath(import.meta.url)), "..", "src-tauri", "resources", "pdfium");
const libName = build.lib.at(-1);
const url = `https://github.com/bblanchon/pdfium-binaries/releases/download/chromium/${VERSION}/${build.asset}`;

console.log(`Downloading PDFium ${VERSION}: ${build.asset}`);
const res = await fetch(url);
if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
const bytes = Buffer.from(await res.arrayBuffer());

const actual = createHash("sha256").update(bytes).digest("hex");
if (actual !== build.sha256) {
  throw new Error(`Checksum mismatch, nothing installed.\n  expected ${build.sha256}\n  got      ${actual}`);
}
console.log("Checksum OK");

const tmp = mkdtempSync(join(tmpdir(), "mech-pdfium-"));
try {
  writeFileSync(join(tmp, "pdfium.tgz"), bytes);
  // Relative name + cwd: GNU tar on Windows reads "C:" in a path as a remote host.
  execFileSync("tar", ["-xzf", "pdfium.tgz"], { cwd: tmp, stdio: "inherit" });
  mkdirSync(outDir, { recursive: true });
  copyFileSync(join(tmp, ...build.lib), join(outDir, libName));
  // Licences of PDFium and its dependencies ship with the app (ADR-008).
  cpSync(join(tmp, "licenses"), join(outDir, "licenses"), { recursive: true });
  copyFileSync(join(tmp, "LICENSE"), join(outDir, "licenses", "pdfium-binaries.txt"));
  console.log(`Installed ${libName} in src-tauri/resources/pdfium/`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
