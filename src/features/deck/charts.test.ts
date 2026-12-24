import { describe, expect, it } from "vitest";
import { ticksFor } from "./charts";

describe("ticksFor", () => {
  it("covers the values with round steps", () => {
    expect(ticksFor(0, 31)).toEqual([0, 10, 20, 30, 40]);
    expect(ticksFor(-3, 7)).toEqual([-4, -2, 0, 2, 4, 6, 8]);
  });
  it("has no rounding noise in small steps", () => expect(ticksFor(0, 0.3)).toEqual([0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3]));
  it("works when all values are the same", () => expect(ticksFor(0, 0).length).toBeGreaterThan(1));
});
