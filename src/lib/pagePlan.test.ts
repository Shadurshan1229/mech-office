import { describe, expect, it } from "vitest";
import {
  addFile,
  deletePages,
  duplicatePages,
  flatten,
  keysBetween,
  moveFile,
  movePages,
  nudgePages,
  removeFile,
  rotatePages,
  tagName,
  type Plan,
} from "./pagePlan";

/** Two files: a with 4 pages, b with 2. */
const board = (): Plan => addFile(addFile([], "a", 4), "b", 2);
/** "a1 a2 | b1": output order with section breaks. */
const show = (plan: Plan) =>
  plan.map((s) => s.pages.map((p) => `${p.sourceDocId}${p.sourceIndex + 1}`).join(" ")).join(" | ");
const keys = (plan: Plan, ...names: string[]) =>
  new Set(
    flatten(plan)
      .filter((p) => names.includes(`${p.sourceDocId}${p.sourceIndex + 1}`))
      .map((p) => p.key),
  );

describe("page plan", () => {
  it("adds files once and tags them", () => {
    const plan = board();
    expect(show(plan)).toBe("a1 a2 a3 a4 | b1 b2");
    expect(plan.map((s) => s.tag)).toEqual(["A", "B"]);
    expect(addFile(plan, "a", 4)).toBe(plan);
    expect([0, 25, 26, 27, 52].map(tagName)).toEqual(["A", "Z", "AA", "AB", "BA"]);
  });

  it("reuses a freed tag and keeps the others", () => {
    const plan = addFile(removeFile(board(), "a"), "c", 1);
    expect(plan.map((s) => s.docId + s.tag)).toEqual(["bB", "cA"]);
  });

  it("moves a selection within a file, counted before the pages leave", () => {
    const plan = board();
    expect(show(movePages(plan, keys(plan, "a1"), { docId: "a", index: 3 }))).toBe("a2 a3 a1 a4 | b1 b2");
    expect(show(movePages(plan, keys(plan, "a1", "a3"), { docId: "a", index: 4 }))).toBe("a2 a4 a1 a3 | b1 b2");
    expect(show(movePages(plan, keys(plan, "a4"), { docId: "a", index: 0 }))).toBe("a4 a1 a2 a3 | b1 b2");
  });

  it("moves a selection between files", () => {
    const plan = board();
    expect(show(movePages(plan, keys(plan, "a2", "b2"), { docId: "b", index: 0 }))).toBe("a1 a3 a4 | a2 b2 b1");
  });

  it("returns the same plan when a drop changes nothing", () => {
    const plan = board();
    expect(movePages(plan, keys(plan, "a2"), { docId: "a", index: 1 })).toBe(plan);
    expect(movePages(plan, keys(plan, "a2"), { docId: "a", index: 2 })).toBe(plan);
    expect(movePages(plan, new Set(), { docId: "a", index: 2 })).toBe(plan);
  });

  it("nudges by keyboard and crosses into the next file", () => {
    const plan = board();
    expect(show(nudgePages(plan, keys(plan, "a2", "a3"), 1))).toBe("a1 a4 a2 a3 | b1 b2");
    expect(show(nudgePages(plan, keys(plan, "a2", "a3"), -1))).toBe("a2 a3 a1 a4 | b1 b2");
    expect(show(nudgePages(plan, keys(plan, "a4"), 1))).toBe("a1 a2 a3 | a4 b1 b2");
    expect(show(nudgePages(plan, keys(plan, "b1"), -1))).toBe("a1 a2 a3 a4 b1 | b2");
    expect(nudgePages(plan, keys(plan, "a1"), -1)).toBe(plan);
  });

  it("rotates in quarter turns and comes back to zero", () => {
    let plan = board();
    const one = keys(plan, "a1");
    const seen = Array.from({ length: 4 }, () => flatten((plan = rotatePages(plan, one)))[0]!.rotation);
    expect(seen).toEqual([90, 180, 270, 0]);
    expect(flatten(plan)[1]!.rotation).toBe(0);
  });

  it("duplicates next to the original, with its own key", () => {
    const start = board();
    const plan = duplicatePages(rotatePages(start, keys(start, "a2")), keys(start, "a2"));
    expect(show(plan)).toBe("a1 a2 a2 a3 a4 | b1 b2");
    const [, first, copy] = flatten(plan);
    expect(copy!.rotation).toBe(90);
    expect(copy!.key).not.toBe(first!.key);
  });

  it("deletes pages but keeps the file on the board", () => {
    const plan = board();
    const left = deletePages(plan, keys(plan, "b1", "b2", "a1"));
    expect(show(left)).toBe("a2 a3 a4 | ");
    expect(left).toHaveLength(2);
  });

  it("removing a file takes its pages from everywhere and returns guests", () => {
    const plan = board();
    const mixed = movePages(plan, keys(plan, "a1", "b1"), { docId: "b", index: 0 });
    expect(show(mixed)).toBe("a2 a3 a4 | a1 b1 b2");
    expect(show(removeFile(mixed, "b"))).toBe("a2 a3 a4 a1");
    expect(show(removeFile(mixed, "a"))).toBe("b1 b2");
  });

  it("reorders files and selects ranges in board order", () => {
    const plan = moveFile(board(), "b", 0);
    expect(show(plan)).toBe("b1 b2 | a1 a2 a3 a4");
    const all = flatten(plan).map((p) => p.key);
    expect(keysBetween(plan, all[3]!, all[1]!)).toEqual(all.slice(1, 4));
    expect(keysBetween(plan, "gone", all[1]!)).toEqual([all[1]]);
  });
});
