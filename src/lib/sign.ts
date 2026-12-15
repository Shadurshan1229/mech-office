/** Where signatures sit on a page. Everything is in PDF points from the top left corner of the page as shown. */

export type Size = [width: number, height: number];
export type Box = { x: number; y: number; w: number; h: number };
export type Point = { x: number; y: number };
export type Corner = "nw" | "ne" | "sw" | "se";

/** A signature on a page, with the spot its date goes. */
export type Placement = {
  id: string;
  signatureId: string;
  /** 0-based. */
  page: number;
  box: Box;
  /** Top left corner of the date. Kept while dates are off, so they come back where they were. */
  date: Point;
};

/** Size of a new signature: as in Figma, 168 pt wide. Tall ones stop at a sensible height. */
const START_W = 168;
const START_H = 72;
const MIN_SIDE = 12;
const DATE_GAP = 14;

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));

/** Moves a box back onto the page. One that is larger than the page starts at the corner. */
export const keepOnPage = <T extends Box>(box: T, [w, h]: Size): T => ({
  ...box,
  x: clamp(box.x, 0, w - box.w),
  y: clamp(box.y, 0, h - box.h),
});

/** First size of a picture on this page. `ratio` is width / height. */
export function startSize(ratio: number, [pageW, pageH]: Size): { w: number; h: number } {
  const w = Math.min(START_W, START_H * ratio, pageW * 0.6, pageH * 0.3 * ratio);
  return { w, h: w / ratio };
}

export const centredOn = ({ x, y }: Point, { w, h }: { w: number; h: number }, page: Size): Box =>
  keepOnPage({ x: x - w / 2, y: y - h / 2, w, h }, page);

/** Beside the signature and level with its foot. Left of it, or below, if there is no room. */
export function dateSpot(box: Box, date: Size, page: Size): Point {
  const [w, h] = date;
  const y = box.y + box.h - h - box.h * 0.08;
  if (box.x + box.w + DATE_GAP + w <= page[0]) return { x: box.x + box.w + DATE_GAP, y };
  if (box.x - DATE_GAP - w >= 0) return { x: box.x - DATE_GAP - w, y };
  const below = box.y + box.h + 4;
  return { x: clamp(box.x, 0, page[0] - w), y: below + h <= page[1] ? below : Math.max(0, box.y - h - 4) };
}

/** Moves the signature as far as the page allows, and its date by the same distance. */
export function move(placement: Placement, dx: number, dy: number, page: Size, date: Size): Placement {
  const box = keepOnPage({ ...placement.box, x: placement.box.x + dx, y: placement.box.y + dy }, page);
  const spot = {
    x: placement.date.x + box.x - placement.box.x,
    y: placement.date.y + box.y - placement.box.y,
  };
  return { ...placement, box, date: keepDate(spot, date, page) };
}

export function keepDate(spot: Point, [w, h]: Size, page: Size): Point {
  const { x, y } = keepOnPage({ ...spot, w, h }, page);
  return { x, y };
}

/** Drags one corner to `to`. The opposite corner stays. `ratio` locks the shape. */
export function resize(box: Box, corner: Corner, to: Point, page: Size, ratio: number | null): Box {
  const west = corner === "nw" || corner === "sw";
  const north = corner === "nw" || corner === "ne";
  const fixed = { x: west ? box.x + box.w : box.x, y: north ? box.y + box.h : box.y };
  const room = { w: west ? fixed.x : page[0] - fixed.x, h: north ? fixed.y : page[1] - fixed.y };
  let w = clamp(west ? fixed.x - to.x : to.x - fixed.x, MIN_SIDE, room.w);
  let h = clamp(north ? fixed.y - to.y : to.y - fixed.y, MIN_SIDE, room.h);
  if (ratio !== null) {
    // Follows whichever direction was pulled further.
    w = clamp(Math.max(w, h * ratio), MIN_SIDE * Math.max(1, ratio), Math.min(room.w, room.h * ratio));
    h = w / ratio;
  }
  return { x: west ? fixed.x - w : fixed.x, y: north ? fixed.y - h : fixed.y, w, h };
}

/** Back to the shape of its picture, at the same width if the page has room for it. */
export function natural(box: Box, ratio: number, page: Size): Box {
  const w = Math.min(box.w, page[1] * ratio);
  return keepOnPage({ ...box, w, h: w / ratio }, page);
}

/** The same spot on a page of another size: as far across and down, at the same size in points. */
export function onPage(placement: Placement, page: number, from: Size, to: Size, date: Size): Placement {
  if (page === placement.page) return placement;
  const { box } = placement;
  if (from[0] === to[0] && from[1] === to[1]) return { ...placement, page };
  const fits = Math.min(1, to[0] / box.w, to[1] / box.h);
  const size = { w: box.w * fits, h: box.h * fits };
  const centre = { x: ((box.x + box.w / 2) / from[0]) * to[0], y: ((box.y + box.h / 2) / from[1]) * to[1] };
  const next = centredOn(centre, size, to);
  const spot = { x: next.x + placement.date.x - box.x, y: next.y + placement.date.y - box.y };
  return { ...placement, page, box: next, date: keepDate(spot, date, to) };
}

/** What the engine gets: one entry for each picture on each page. `date` is the index of the date picture. */
export type Stamp = { image: number; page: number; rect: [number, number, number, number] };

export function stamps(
  placements: Placement[],
  pages: Size[],
  everyPage: boolean,
  date: { size: Size } | null,
): { signatures: string[]; stamps: Stamp[] } {
  const signatures = [...new Set(placements.map((p) => p.signatureId))];
  const list: Stamp[] = [];
  const dateSize: Size = date?.size ?? [0, 0];
  for (const placement of placements) {
    const targets = everyPage ? pages.map((_, i) => i) : [placement.page];
    for (const page of targets) {
      const p = onPage(placement, page, pages[placement.page]!, pages[page]!, dateSize);
      list.push({ image: signatures.indexOf(p.signatureId), page, rect: [p.box.x, p.box.y, p.box.w, p.box.h] });
      // The date picture comes after the signatures.
      if (date) list.push({ image: signatures.length, page, rect: [p.date.x, p.date.y, ...dateSize] });
    }
  }
  return { signatures, stamps: list };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "14 Dec 2026". */
export const dateText = (day: Date): string => `${day.getDate()} ${MONTHS[day.getMonth()]} ${day.getFullYear()}`;
