import { describe, expect, it } from "vitest";
import { defaultFilter, exportNames, filterImages, pageLayout, pagesFrom, templateError, type ImageInfo } from "./images";

const image = (id: number, change: Partial<ImageInfo> = {}): ImageInfo => ({
  id,
  page: id + 1,
  widthPx: 800,
  heightPx: 600,
  format: "jpg",
  bytes: 1000,
  duplicate: false,
  background: false,
  ...change,
});

describe("image filter", () => {
  const images = [image(0), image(1, { duplicate: true }), image(2, { heightPx: 63 }), image(3, { background: true })];

  it("hides small images, duplicates and backgrounds, and says how many", () => {
    const result = filterImages(images, defaultFilter(images));
    expect(result.shown.map((i) => i.id)).toEqual([0]);
    expect(result).toMatchObject({ small: 1, duplicates: 1, backgrounds: 1 });
    const all = filterImages(images, { skipSmall: false, skipDuplicates: false, includeBackgrounds: true });
    expect(all.shown).toHaveLength(4);
  });

  it("shows the pages of a scan, which are all backgrounds", () => {
    const scan = [image(0, { background: true }), image(1, { background: true }), image(2, { widthPx: 8 })];
    expect(defaultFilter(scan).includeBackgrounds).toBe(true);
    expect(defaultFilter([image(0)]).includeBackgrounds).toBe(false);
  });
});

describe("names", () => {
  it("sort the same way as the pages", () => {
    expect(exportNames([2, 2, 11], "{page}-{index}.{ext}", "deck")).toEqual(["02-01.{ext}", "02-02.{ext}", "11-03.{ext}"]);
    expect(exportNames([7, 120], "{name} {page}", "deck")).toEqual(["deck 007", "deck 120"]);
  });

  it("must differ between files", () => {
    expect(templateError("{name}.{ext}", ["{index}"])).toContain("{index}");
    expect(templateError("{index}", ["{index}"])).toBeUndefined();
  });
});

describe("page choice", () => {
  it("lists each page once, in order", () => {
    expect(pagesFrom("5, 1-3, 2", 9)).toEqual([1, 2, 3, 5]);
    expect(pagesFrom("12", 9)).toContain("outside");
  });
});

// The same cases as `pages_fit_the_image_or_the_sheet` in convert.rs.
describe("page layout", () => {
  it("matches the engine", () => {
    const same = { a4: false, orientation: "auto", marginMm: 0 } as const;
    const scan = pageLayout(2480, 3508, same);
    expect(scan.width).toBeCloseTo(595, 0);
    expect(scan.height).toBeCloseTo(842, 0);
    expect(pageLayout(64, 32, same)).toMatchObject({ width: 64, height: 32 });
    const sheet = pageLayout(1000, 500, { ...same, a4: true, marginMm: 10 });
    expect(sheet.width).toBe(841.89);
    expect(sheet.image.x).toBeCloseTo(28.35, 1);
    expect(sheet.image.x * 2 + sheet.image.width).toBeCloseTo(sheet.width, 1);
    expect(pageLayout(1000, 500, { a4: true, orientation: "portrait", marginMm: 0 }).width).toBe(595.276);
  });
});
