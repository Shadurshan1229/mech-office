// Prints the text of one version from CHANGELOG.md, for the release workflow. Fails if there is none.
import { readFileSync } from "node:fs";

const version = process.argv[2];
const sections = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8").replaceAll("\r\n", "\n").split(/^## /m);
const text = sections.find((s) => s.split("\n")[0].trim() === version)?.split("\n").slice(1).join("\n").trim();
if (!text) {
  console.error(`CHANGELOG.md has nothing about ${version}.`);
  process.exit(1);
}
console.log(text);
