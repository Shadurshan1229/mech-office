/** Draws signatures and dates into transparent PNGs. */

import type { Size } from "./sign";

/** Ink is document content, so these are fixed colours and not tokens (ADR-010). */
export const INKS = [
  { name: "Navy", color: "#1B2A4A" },
  { name: "Black", color: "#141417" },
  { name: "Blue", color: "#1A4CD9" },
] as const;

/** Pen widths on the drawing pad, in pixels. */
export const WEIGHTS = [
  { name: "Thin", width: 2.5, sample: 1 },
  { name: "Medium", width: 4, sample: 2 },
  { name: "Thick", width: 6.5, sample: 4 },
] as const;

/** Handwriting for typed signatures (fonts.css). */
export const HANDS = ["Homemade Apple", "Yellowtail", "Satisfy"] as const;
export type Hand = (typeof HANDS)[number];

/** Saved size of drawn and typed signatures (DATA_MODELS.md). */
export const SIGNATURE_PX = { width: 1200, height: 400 } as const;
const MARGIN = 16;
/** A lone dot is not blown up to fill the picture. */
const MAX_SCALE = 8;

export type Stroke = { x: number; y: number }[];

const n = (v: number) => Number(v.toFixed(2));

/** A smooth line through the points. A single point becomes a dot. */
export function strokePath(points: Stroke): string {
  const [first, ...rest] = points;
  if (!first) return "";
  const start = `M${n(first.x)} ${n(first.y)}`;
  if (rest.length === 0) return `${start}L${n(first.x)} ${n(first.y)}`;
  let path = start;
  for (let i = 0; i < rest.length - 1; i++) {
    const [a, b] = [rest[i]!, rest[i + 1]!];
    path += `Q${n(a.x)} ${n(a.y)} ${n((a.x + b.x) / 2)} ${n((a.y + b.y) / 2)}`;
  }
  const last = rest[rest.length - 1]!;
  return `${path}L${n(last.x)} ${n(last.y)}`;
}

export type Fit = { scale: number; dx: number; dy: number };

/** Scales everything drawn to fill the saved picture and centres it, wherever on the pad it was. */
export function fitStrokes(strokes: Stroke[], pen: number): Fit | null {
  const points = strokes.flat();
  if (points.length === 0) return null;
  const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
  const half = pen / 2;
  const [x0, x1] = [Math.min(...xs) - half, Math.max(...xs) + half];
  const [y0, y1] = [Math.min(...ys) - half, Math.max(...ys) + half];
  const { width, height } = SIGNATURE_PX;
  const scale = Math.min((width - 2 * MARGIN) / (x1 - x0), (height - 2 * MARGIN) / (y1 - y0), MAX_SCALE);
  return { scale, dx: width / 2 - ((x0 + x1) / 2) * scale, dy: height / 2 - ((y0 + y1) / 2) * scale };
}

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const el = document.createElement("canvas");
  [el.width, el.height] = [width, height];
  const context = el.getContext("2d");
  if (!context) throw new Error("This window cannot draw pictures.");
  return [el, context];
}

export function drawStrokes(strokes: Stroke[], color: string, pen: number): HTMLCanvasElement {
  const [el, context] = canvas(SIGNATURE_PX.width, SIGNATURE_PX.height);
  const fit = fitStrokes(strokes, pen);
  if (!fit) return el;
  context.setTransform(fit.scale, 0, 0, fit.scale, fit.dx, fit.dy);
  context.strokeStyle = color;
  context.lineWidth = pen;
  context.lineCap = "round";
  context.lineJoin = "round";
  for (const stroke of strokes) context.stroke(new Path2D(strokePath(stroke)));
  return el;
}

/** The font must be loaded (`loadHands`). */
export function drawTyped(text: string, hand: Hand, color: string): HTMLCanvasElement {
  const { width, height } = SIGNATURE_PX;
  const [el, context] = canvas(width, height);
  if (!text.trim()) return el;
  const font = (size: number) => `${size}px "${hand}", cursive`;
  context.font = font(100);
  const size = (m: TextMetrics) => ({
    w: m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
    h: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent,
  });
  const probe = size(context.measureText(text.trim()));
  const scale = Math.min((width - 2 * MARGIN) / probe.w, (height - 2 * MARGIN) / probe.h);
  context.font = font(100 * scale);
  context.fillStyle = color;
  const m = context.measureText(text.trim());
  const { w, h } = size(m);
  context.fillText(text.trim(), (width - w) / 2 + m.actualBoundingBoxLeft, (height - h) / 2 + m.actualBoundingBoxAscent);
  return el;
}

export const loadHands = () => Promise.all(HANDS.map((hand) => document.fonts.load(`40px "${hand}"`)));

export async function toPng(el: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => el.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("The picture could not be made.");
  return new Uint8Array(await blob.arrayBuffer());
}

export type DatePicture = { png: Uint8Array; url: string; /** In points. */ size: Size };

const DATE_PT = 12;
const DATE_PX_PER_PT = 8;

/** The date as a picture, so it looks the same on screen and in the file. */
export async function drawDate(text: string): Promise<DatePicture> {
  const font = `${DATE_PT}px "Space Grotesk", sans-serif`;
  await document.fonts.load(font);
  const [, probe] = canvas(1, 1);
  probe.font = font;
  const size: Size = [Math.ceil(probe.measureText(text).width) + 2, Math.ceil(DATE_PT * 1.4)];
  const [el, context] = canvas(size[0] * DATE_PX_PER_PT, size[1] * DATE_PX_PER_PT);
  context.scale(DATE_PX_PER_PT, DATE_PX_PER_PT);
  context.font = font;
  context.fillStyle = INKS[1].color;
  context.textBaseline = "alphabetic";
  context.fillText(text, 1, DATE_PT * 1.1);
  return { png: await toPng(el), url: el.toDataURL(), size };
}
