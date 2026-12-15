// Writes the licences of everything that ships in the app to src-tauri/resources/THIRD-PARTY-NOTICES.txt.
// Run after changing dependencies: npm run notices
// PDFium's own licences are bundled as separate files.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const TARGETS = ["x86_64-pc-windows-msvc", "aarch64-apple-darwin"];
const packages = new Map();

function add(name, version, licence, dir) {
  const files = readdirSync(dir)
    .filter((f) => /^(licen[cs]e|copying|copyright|notice|unlicense)/i.test(f) && !/\.(rs|json|spdx)$/i.test(f))
    .sort();
  const texts = files.flatMap((f) => {
    try {
      return [readFileSync(join(dir, f), "utf8").replace(/\r\n/g, "\n").trim()];
    } catch {
      return [];
    }
  });
  packages.set(`${name} ${version}`, { licence: licence ?? "see text", texts });
}

// Rust: what the app links on each system, without build and test tools.
for (const target of TARGETS) {
  const args = ["metadata", "--locked", "--format-version", "1", "--filter-platform", target, "--manifest-path", join(root, "src-tauri", "Cargo.toml")];
  const meta = JSON.parse(execFileSync("cargo", args, { maxBuffer: 1 << 28 }));
  const byId = new Map(meta.packages.map((p) => [p.id, p]));
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
  const seen = new Set();
  const queue = [meta.resolve.root];
  while (queue.length > 0) {
    const id = queue.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const dep of nodes.get(id).deps) if (dep.dep_kinds.some((k) => k.kind === null)) queue.push(dep.pkg);
  }
  seen.delete(meta.resolve.root);
  for (const id of seen) {
    const p = byId.get(id);
    add(p.name, p.version, p.license, dirname(p.manifest_path));
  }
}

// Interface: everything in package-lock.json that is not a development tool.
const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8")).packages;
for (const [path, info] of Object.entries(lock)) {
  const dir = join(root, path);
  if (path && !info.dev && existsSync(dir)) add(path.replace(/^.*node_modules\//, ""), info.version, info.license, dir);
}

// The same text is printed once, under the names of all packages that use it.
const sorted = [...packages].sort(([a], [b]) => (a < b ? -1 : 1));
const groups = new Map();
for (const [name, { texts }] of sorted) {
  for (const text of texts) {
    const key = text.replace(/\s+/g, " ");
    if (!groups.has(key)) groups.set(key, { text, names: [] });
    groups.get(key).names.push(name);
  }
}
const line = "=".repeat(80);
const list = sorted.map(([name, { licence }]) => `${name} (${licence})`).join("\n");
const parts = [...groups.values()].map(({ text, names }) => `${line}\n${names.join(", ")}\n${line}\n\n${text}\n`);
const intro = `MECH Office uses the open source software below. PDFium's licences are in the pdfium folder next to this file.
The source code of every package is at crates.io or npmjs.com under the name and version given here.

${list}

The licence texts follow.
`;
writeFileSync(join(root, "src-tauri", "resources", "THIRD-PARTY-NOTICES.txt"), `${intro}\n${parts.join("\n")}`);
const missing = [...packages].filter(([, p]) => p.texts.length === 0).map(([n]) => n);
console.log(`${packages.size} packages. Without a licence file: ${missing.length ? missing.join(", ") : "none"}`);
