import { describe, expect, it } from "vitest";
import { clampZoom, stepZoom } from "../../../lib/zoom";
import { anchorAt, anchorTop, layoutPages, pageAt, startingZoom } from "./layout";

const A4: [number, number] = [595, 842];
const sizes: [number, number][] = [A4, [842, 595], A4];

describe("canvas layout", () => {
  const layout = layoutPages(sizes, 1);

  it("stacks pages with a gap and sizes the canvas to the widest", () => {
    expect(layout.pages[0]).toEqual({ top: 16, width: 793, height: 1123 });
    expect(layout.pages[1]!.top).toBe(16 + 1123 + 16);
    expect(layout.width).toBe(1123 + 32);
    const last = layout.pages[2]!;
    expect(layout.height).toBe(last.top + last.height + 16);
  });

  it("finds the page at a scroll position", () => {
    expect(pageAt(layout, 0)).toBe(0);
    expect(pageAt(layout, layout.pages[1]!.top - 1)).toBe(0);
    expect(pageAt(layout, layout.pages[1]!.top)).toBe(1);
    expect(pageAt(layout, 1e9)).toBe(2);
  });

  it("keeps the same spot in view across zoom", () => {
    const anchor = anchorAt(layout, layout.pages[2]!.top + 300);
    const zoomed = layoutPages(sizes, 2);
    expect(anchor.page).toBe(2);
    expect(anchorTop(zoomed, anchor)).toBeCloseTo(zoomed.pages[2]!.top + 600, -1);
    expect(anchorTop(layout, anchor)).toBeCloseTo(layout.pages[2]!.top + 300);
  });

  it("starts at 100% unless the page is too wide", () => {
    expect(startingZoom([A4], 1200)).toBe(1);
    const z = startingZoom([A4], 500);
    expect(layoutPages([A4], z).width).toBeLessThanOrEqual(500);
  });
});

describe("zoom steps", () => {
  it("moves to the next step and stops at the ends", () => {
    expect(stepZoom(1, 1)).toBe(1.1);
    expect(stepZoom(1, -1)).toBe(0.9);
    expect(stepZoom(0.82, 1)).toBe(0.9);
    expect(stepZoom(4, 1)).toBe(4);
    expect(stepZoom(0.25, -1)).toBe(0.25);
    expect(clampZoom(99)).toBe(4);
  });
});
