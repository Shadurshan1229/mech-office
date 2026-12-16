import { describe, expect, it } from "vitest";
import { noteLines } from "./releaseNotes";

describe("release notes", () => {
  it("takes the list items as plain text", () => {
    expect(noteLines("Intro\r\n\r\n- **Home:** a new `start` screen\r\n* See [the page](https://example.com)\nEnd")).toEqual([
      "Home: a new start screen",
      "See the page",
    ]);
  });
  it("copes with nothing and with too much", () => {
    expect(noteLines(null)).toEqual([]);
    expect(noteLines("No list here")).toEqual([]);
    expect(noteLines("- a\n".repeat(50))).toHaveLength(6);
    expect(noteLines(`- ${"x".repeat(999)}`)[0]).toHaveLength(200);
  });
});
