// @vitest-environment jsdom
import JSZip from "jszip";
import { expect, it } from "vitest";
import { blankDeck } from "./blank";

it("makes a package in which every link leads to a part, and all XML is well formed", async () => {
  const zip = await JSZip.loadAsync(await blankDeck());
  const names = Object.keys(zip.files).filter((n) => !zip.files[n]!.dir);
  for (const name of names) {
    const xml = new DOMParser().parseFromString(await zip.file(name)!.async("string"), "application/xml");
    expect(xml.querySelector("parsererror"), name).toBeNull();
    if (!name.endsWith(".rels")) continue;
    const from = new URL(name.replace("_rels/", "").replace(/\.rels$/, ""), "http://x/");
    for (const rel of xml.querySelectorAll("Relationship")) expect(names).toContain(new URL(rel.getAttribute("Target")!, from).pathname.slice(1));
  }
});
