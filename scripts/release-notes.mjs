// Prints the text of one version from CHANGELOG.md, for the release workflow. Fails if there is none.
// A test version such as 0.5.0-beta.1 may have a text of its own, otherwise it has that of 0.5.0.
import { readFileSync } from "node:fs";

const version = process.argv[2];
const sections = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8").replaceAll("\r\n", "\n").split(/^## /m);
const textOf = (wanted) => sections.find((s) => s.split("\n")[0].trim() === wanted)?.split("\n").slice(1).join("\n").trim();
const text = textOf(version) || textOf(version?.split("-")[0]);
if (!text) {
  console.error(`CHANGELOG.md has nothing about ${version}.`);
  process.exit(1);
}
console.log(text);
