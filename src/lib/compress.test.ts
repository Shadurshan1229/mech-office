import { describe, expect, it } from "vitest";
import { changeLabel, defaultOptions, presetOf, withDpi, withPreset, withQuality } from "./compress";

describe("compress options", () => {
  it("knows its presets and notices changes by hand", () => {
    const o = defaultOptions("balanced");
    expect(o).toMatchObject({ dpi: 150, quality: 80, stripMetadata: true, removeUnused: true, grayscale: false });
    expect(presetOf(o)?.id).toBe("balanced");
    expect(presetOf(withQuality(o, 50))).toBeNull();
    expect(presetOf(withPreset({ ...o, grayscale: true }, "strong"))?.id).toBe("strong");
    expect(withPreset({ ...o, grayscale: true }, "strong").grayscale).toBe(true);
  });

  it("never asks for lossless and a lower resolution together", () => {
    expect(withDpi(defaultOptions("light"), 96)).toMatchObject({ dpi: 96, quality: 80 });
    expect(withQuality(defaultOptions("strong"), null)).toMatchObject({ dpi: null, quality: null });
    expect(withDpi(defaultOptions("strong"), null)).toMatchObject({ dpi: null, quality: 60 });
  });
});

describe("changeLabel", () => {
  it("shows the saving", () => {
    expect(changeLabel(4_800_000, 1_300_000)).toBe("-73%");
    expect(changeLabel(1000, 996)).toBe("-0.4%");
    expect(changeLabel(1_000_000, 10)).toBe("-99%");
    expect(changeLabel(1000, 1000)).toBe("0%");
    expect(changeLabel(1000, 1200)).toBe("0%");
    expect(changeLabel(0, 0)).toBe("0%");
  });
});
