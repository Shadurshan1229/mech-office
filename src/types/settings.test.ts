import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, parseRecent, parseSettings } from "./settings";

describe("parseSettings", () => {
  it("returns the documented defaults for a missing file", () => {
    expect(parseSettings(null)).toEqual({
      theme: "system",
      density: "comfortable",
      saveLocation: "next-to-original",
      nameSuffix: " - {tool}",
      reopenLastFiles: true,
      compressPreset: "balanced",
      openFilesIn: "preview",
      checkForUpdates: true,
      testVersions: false,
      recentLimit: 20,
    });
  });

  it("keeps valid values and replaces only the invalid ones", () => {
    const s = parseSettings({ theme: "dark", recentLimit: -4, compressPreset: "ultra" });
    expect(s.theme).toBe("dark");
    expect(s.recentLimit).toBe(DEFAULT_SETTINGS.recentLimit);
    expect(s.compressPreset).toBe("balanced");
  });

  it("accepts a fixed folder path as saveLocation", () => {
    expect(parseSettings({ saveLocation: "D:\\Out" }).saveLocation).toBe("D:\\Out");
  });

  it("drops unknown keys and survives garbage", () => {
    expect(parseSettings({ foo: 1 })).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("nonsense")).toEqual(DEFAULT_SETTINGS);
  });
});

describe("parseRecent", () => {
  it("drops broken entries and keeps good ones", () => {
    const good = { path: "/a.pdf", name: "a.pdf", sizeBytes: 1, pageCount: 2, openedAt: "2026-12-15T00:00:00Z" };
    expect(parseRecent([good, { path: "" }, null])).toEqual([good]);
    expect(parseRecent("nope")).toEqual([]);
  });
});
