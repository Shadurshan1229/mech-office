import { describe, expect, it } from "vitest";
import { emptyWeek, mondayOf, parseWeekStats, thisWeek } from "./stats";

describe("week stats", () => {
  it("starts weeks on Monday", () => {
    expect(mondayOf(new Date(2026, 11, 14, 0, 1))).toBe("2026-12-14");
    expect(mondayOf(new Date(2026, 11, 20, 23, 59))).toBe("2026-12-14");
    expect(mondayOf(new Date(2027, 0, 1))).toBe("2026-12-28");
  });

  it("starts again at zero in a new week or with unreadable data", () => {
    const week = { ...emptyWeek(new Date(2026, 11, 15)), savedBytes: 500 };
    expect(thisWeek(week, new Date(2026, 11, 20)).savedBytes).toBe(500);
    expect(thisWeek(week, new Date(2026, 11, 21))).toEqual(emptyWeek(new Date(2026, 11, 21)));
    expect(parseWeekStats({ weekStart: "soon", savedBytes: -4 }).savedBytes).toBe(0);
  });
});
