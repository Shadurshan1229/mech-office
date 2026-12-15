/** Where every page sits in the scrolling canvas, worked out from page sizes alone. */

/** CSS pixels per PDF point at 100%: 96 px per inch / 72 pt per inch. */
export const PX_PER_PT = 96 / 72;
export const PAGE_GAP = 16;
/** Space around the pages. */
export const CANVAS_PAD = 16;

export type PageBox = { top: number; width: number; height: number };
export type CanvasLayout = { pages: PageBox[]; width: number; height: number };

export function layoutPages(sizes: [number, number][], zoom: number): CanvasLayout {
  let top = CANVAS_PAD;
  let width = 0;
  const pages = sizes.map(([w, h]) => {
    const box = { top, width: Math.round(w * PX_PER_PT * zoom), height: Math.round(h * PX_PER_PT * zoom) };
    top += box.height + PAGE_GAP;
    width = Math.max(width, box.width);
    return box;
  });
  return { pages, width: width + CANVAS_PAD * 2, height: top - PAGE_GAP + CANVAS_PAD };
}

/** Index of the page at height `y`. A gap belongs to the page above it. */
export function pageAt({ pages }: CanvasLayout, y: number): number {
  let lo = 0;
  let hi = pages.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (pages[mid]!.top <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** A spot in the document that stays the same when zoom changes. */
export type Anchor = { page: number; fraction: number };

export function anchorAt(layout: CanvasLayout, y: number): Anchor {
  const page = pageAt(layout, y);
  const box = layout.pages[page]!;
  return { page, fraction: (y - box.top) / Math.max(box.height, 1) };
}

export function anchorTop(layout: CanvasLayout, { page, fraction }: Anchor): number {
  const box = layout.pages[Math.min(page, layout.pages.length - 1)]!;
  return box.top + fraction * box.height;
}

/** Largest zoom up to 100% at which the widest page fits `viewportWidth`. */
export function startingZoom(sizes: [number, number][], viewportWidth: number): number {
  const widest = Math.max(...sizes.map(([w]) => w)) * PX_PER_PT;
  return Math.min(1, Math.floor(((viewportWidth - CANVAS_PAD * 2) / widest) * 100) / 100);
}
