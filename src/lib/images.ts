/** Logic for the three image tools. Pure, no Tauri. */

import { parseRanges } from "./splitRanges";
import type { Rotation } from "./pagePlan";

export const MIN_SIDE_PX = 64;

/** One image in a PDF, as the engine reports it (DATA_MODELS.md). */
export type ImageInfo = {
  id: number;
  /** First page it appears on, 1-based. */
  page: number;
  widthPx: number;
  heightPx: number;
  /** File type of the "Original" export. */
  format: "jpg" | "jp2" | "png";
  bytes: number;
  duplicate: boolean;
  background: boolean;
};

export type ImageFormat = "original" | "png" | "jpg";
export type ImageFilter = { skipSmall: boolean; skipDuplicates: boolean; includeBackgrounds: boolean };

const isSmall = (i: ImageInfo) => Math.min(i.widthPx, i.heightPx) < MIN_SIDE_PX;

/** A scan is nothing but page backgrounds: hiding them would leave an empty screen. */
export function defaultFilter(images: ImageInfo[]): ImageFilter {
  const includeBackgrounds = images.some((i) => i.background) && images.every((i) => i.background || isSmall(i));
  return { skipSmall: true, skipDuplicates: true, includeBackgrounds };
}

export type Filtered = { shown: ImageInfo[]; small: number; duplicates: number; backgrounds: number };

/** Splits images into those shown and why the others are not. Each one is counted once. */
export function filterImages(images: ImageInfo[], filter: ImageFilter): Filtered {
  const result: Filtered = { shown: [], small: 0, duplicates: 0, backgrounds: 0 };
  for (const image of images) {
    if (filter.skipDuplicates && image.duplicate) result.duplicates++;
    else if (filter.skipSmall && isSmall(image)) result.small++;
    else if (!filter.includeBackgrounds && image.background) result.backgrounds++;
    else result.shown.push(image);
  }
  return result;
}

const padded = (n: number, highest: number) => String(n).padStart(Math.max(2, String(highest).length), "0");

/** Fills in `{name}`, `{page}` and `{index}`. `{ext}` is left for the engine, which knows the file type. */
export function exportNames(pages: number[], template: string, name: string): string[] {
  const last = Math.max(...pages);
  return pages.map((page, i) =>
    template
      .replaceAll("{name}", name)
      .replaceAll("{page}", padded(page, last))
      .replaceAll("{index}", padded(i + 1, pages.length)),
  );
}

/** What is wrong with a name template, if anything. `needed` are the parts that keep names apart. */
export function templateError(template: string, needed: string[]): string | undefined {
  if (needed.some((part) => template.includes(part))) return undefined;
  return `Keep ${needed.join(" or ")} in the name, so each file gets its own.`;
}

/** Page numbers (1-based, in order, each once) from "1-4, 8". Or what is wrong with the text. */
export function pagesFrom(text: string, pageCount: number): number[] | string {
  const ranges = parseRanges(text, pageCount);
  if (typeof ranges === "string") return ranges;
  const pages = ranges.flatMap((r) => Array.from({ length: r.end - r.start + 1 }, (_, i) => r.start + i));
  return [...new Set(pages)].sort((a, b) => a - b);
}

export type PageSetup = { a4: boolean; orientation: "auto" | "portrait" | "landscape"; marginMm: number };
export type Box = { x: number; y: number; width: number; height: number };

const A4 = { width: 595.276, height: 841.89 };
const A4_WIDE = { width: A4.height, height: A4.width };

/**
 * Page size and the image's place on it, in points from the top left. The engine does the same
 * sums in `convert.rs`; this one draws the preview.
 */
export function pageLayout(width: number, height: number, setup: PageSetup): { width: number; height: number; image: Box } {
  const wide = width > height;
  if (!setup.a4) {
    const sheet = wide ? A4_WIDE : A4;
    const scale = Math.min(sheet.width / width, sheet.height / height, 1);
    const page = { width: Math.max(3, width * scale), height: Math.max(3, height * scale) };
    return { ...page, image: { x: 0, y: 0, ...page } };
  }
  const page = (setup.orientation === "auto" ? wide : setup.orientation === "landscape") ? A4_WIDE : A4;
  const margin = (setup.marginMm / 25.4) * 72;
  const scale = Math.min((page.width - 2 * margin) / width, (page.height - 2 * margin) / height);
  const image = { width: width * scale, height: height * scale };
  return { ...page, image: { x: (page.width - image.width) / 2, y: (page.height - image.height) / 2, ...image } };
}

export const turned = (rotation: Rotation): boolean => rotation % 180 !== 0;

/** Pixels a page gets at this resolution. */
export const pagePixels = ([w, h]: [number, number], dpi: number): [number, number] => [
  Math.round((w / 72) * dpi),
  Math.round((h / 72) * dpi),
];
