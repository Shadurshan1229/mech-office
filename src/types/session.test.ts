import { describe, expect, it } from "vitest";
import { EMPTY_SESSION, parseSession } from "./session";

describe("parseSession", () => {
  it("keeps a valid session", () => {
    const session = { paths: ["C:\\a.pdf", "C:\\b.pdf"], active: "C:\\b.pdf" };
    expect(parseSession(session)).toEqual({ markdown: [], ...session });
  });
  it("starts empty when there is none or it is damaged", () => {
    for (const raw of [undefined, null, "x", { paths: "C:\\a.pdf", active: null }, { paths: [""] }]) {
      expect(parseSession(raw)).toEqual(EMPTY_SESSION);
    }
  });
});
