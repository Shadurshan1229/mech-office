import { describe, expect, it } from "vitest";
import { fitStrokes, SIGNATURE_PX, strokePath } from "./ink";
import { centredOn, dateSpot, dateText, move, natural, onPage, resize, stamps, startSize, type Placement, type Size } from "./sign";

const A4: Size = [595, 842];
const DATE: Size = [70, 17];
const box = { x: 100, y: 700, w: 168, h: 56 };
const placed: Placement = { id: "p", signatureId: "s", page: 0, box, date: dateSpot(box, DATE, A4) };

describe("placing", () => {
  it("starts 168 pt wide, smaller for tall pictures and small pages", () => {
    expect(startSize(3, A4)).toEqual({ w: 168, h: 56 });
    expect(startSize(1, A4)).toEqual({ w: 72, h: 72 });
    expect(startSize(3, [100, 100]).w).toBeCloseTo(60);
  });

  it("centres on the click but stays on the page", () => {
    expect(centredOn({ x: 300, y: 400 }, { w: 168, h: 56 }, A4)).toEqual({ x: 216, y: 372, w: 168, h: 56 });
    expect(centredOn({ x: 590, y: 2 }, { w: 168, h: 56 }, A4)).toMatchObject({ x: 427, y: 0 });
  });

  it("puts the date right, then left, then below", () => {
    expect(dateSpot(box, DATE, A4).x).toBe(282);
    expect(dateSpot({ ...box, x: 420 }, DATE, A4).x).toBe(420 - 14 - 70);
    expect(dateSpot({ ...box, w: 590, x: 0 }, DATE, A4).y).toBe(760);
  });
});

describe("changing", () => {
  it("moves the date along and stops both at the edge", () => {
    const next = move(placed, 10, -20, A4, DATE);
    expect(next.box).toMatchObject({ x: 110, y: 680 });
    expect(next.date.x - placed.date.x).toBe(10);
    expect(move(placed, -500, 500, A4, DATE).box).toMatchObject({ x: 0, y: 786 });
  });

  it("resizes from any corner around the opposite one", () => {
    const se = resize(box, "se", { x: 100 + 210, y: 0 }, A4, 3);
    expect(se).toEqual({ x: 100, y: 700, w: 210, h: 70 });
    const nw = resize(box, "nw", { x: 100 + 84, y: 756 }, A4, 3);
    expect(nw.x + nw.w).toBeCloseTo(268);
    expect(nw.y + nw.h).toBeCloseTo(756);
    expect(nw.w / nw.h).toBeCloseTo(3);
    expect(resize(box, "se", { x: 200, y: 800 }, A4, null)).toMatchObject({ w: 100, h: 100 });
  });

  it("never leaves the page or turns inside out", () => {
    const big = resize(box, "se", { x: 5000, y: 5000 }, A4, 3);
    expect(big.x + big.w).toBeLessThanOrEqual(595);
    expect(big.y + big.h).toBeLessThanOrEqual(842);
    expect(big.w / big.h).toBeCloseTo(3);
    const small = resize(box, "se", { x: 0, y: 0 }, A4, 3);
    expect(small).toMatchObject({ x: 100, y: 700, w: 36, h: 12 });
  });

  it("goes back to the shape of the picture", () => {
    expect(natural({ ...box, h: 140 }, 3, A4)).toEqual(box);
  });
});

describe("every page", () => {
  it("keeps the spot on pages of the same size and the proportions on others", () => {
    expect(onPage(placed, 3, A4, A4, DATE)).toEqual({ ...placed, page: 3 });
    const wide = onPage(placed, 1, A4, [842, 595], DATE);
    expect((wide.box.x + 84) / 842).toBeCloseTo((box.x + 84) / 595);
    expect(wide.box.w).toBe(168);
    const tiny = onPage(placed, 2, A4, [80, 80], DATE);
    expect(tiny.box.w).toBeLessThanOrEqual(80);
    expect(tiny.box.x).toBeGreaterThanOrEqual(0);
  });

  it("lists every picture once and stamps it on each page", () => {
    const second = { ...placed, id: "q", signatureId: "t", page: 1 };
    const pages = [A4, A4, A4];
    const one = stamps([placed, second], pages, false, null);
    expect(one.signatures).toEqual(["s", "t"]);
    expect(one.stamps.map((s) => [s.image, s.page])).toEqual([[0, 0], [1, 1]]);
    const all = stamps([placed, placed], pages, true, { size: DATE });
    expect(all.signatures).toEqual(["s"]);
    expect(all.stamps).toHaveLength(12);
    expect(all.stamps[1]).toEqual({ image: 1, page: 0, rect: [placed.date.x, placed.date.y, 70, 17] });
  });
});

describe("ink", () => {
  it("draws dots and lines", () => {
    expect(strokePath([])).toBe("");
    expect(strokePath([{ x: 1, y: 2 }])).toBe("M1 2L1 2");
    expect(strokePath([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 10 }])).toBe("M0 0Q10 0 15 5L20 10");
  });

  it("fills the saved picture from anywhere on the pad", () => {
    const fit = fitStrokes([[{ x: 400, y: 150 }, { x: 450, y: 160 }]], 4)!;
    const centre = { x: 425 * fit.scale + fit.dx, y: 155 * fit.scale + fit.dy };
    expect(centre.x).toBeCloseTo(SIGNATURE_PX.width / 2);
    expect(centre.y).toBeCloseTo(SIGNATURE_PX.height / 2);
    expect(54 * fit.scale).toBeLessThanOrEqual(SIGNATURE_PX.width);
    expect(fitStrokes([], 4)).toBeNull();
  });
});

it("writes dates the same way everywhere", () => {
  expect(dateText(new Date(2026, 11, 14))).toBe("14 Dec 2026");
  expect(dateText(new Date(2027, 8, 1))).toBe("1 Sep 2027");
});
