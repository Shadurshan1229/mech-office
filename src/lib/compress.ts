import type { Settings } from "../types/settings";

/** Compression choices, as the engine takes them (DATA_MODELS.md). */
export type CompressOptions = {
  /** Images sharper than this are scaled down. Null keeps their resolution. */
  dpi: number | null;
  /** JPEG quality. Null is lossless: every pixel stays as it is. */
  quality: number | null;
  stripMetadata: boolean;
  removeUnused: boolean;
  grayscale: boolean;
};

export type PresetId = Settings["compressPreset"];
export type Preset = { id: PresetId; name: string; hint: string; dpi: number | null; quality: number | null };

export const PRESETS: Preset[] = [
  { id: "light", name: "Light", hint: "Lossless cleanup only", dpi: null, quality: null },
  { id: "balanced", name: "Balanced", hint: "150 DPI · JPEG 80", dpi: 150, quality: 80 },
  { id: "strong", name: "Strong", hint: "96 DPI · JPEG 60", dpi: 96, quality: 60 },
];
export const RECOMMENDED: PresetId = "balanced";

export const DPI_CHOICES = [300, 200, 150, 120, 96, 72];
export const QUALITY_CHOICES = [90, 80, 70, 60, 50];

export function withPreset(options: CompressOptions, id: PresetId): CompressOptions {
  const { dpi, quality } = PRESETS.find((p) => p.id === id)!;
  return { ...options, dpi, quality };
}

export const defaultOptions = (preset: PresetId): CompressOptions =>
  withPreset({ dpi: null, quality: null, stripMetadata: true, removeUnused: true, grayscale: false }, preset);

/** The preset these options match, or null if they were changed by hand. */
export const presetOf = ({ dpi, quality }: CompressOptions): Preset | null =>
  PRESETS.find((p) => p.dpi === dpi && p.quality === quality) ?? null;

/** Scaling means encoding again, so lossless and a lower resolution cannot go together. */
export const withDpi = (o: CompressOptions, dpi: number | null): CompressOptions => ({
  ...o,
  dpi,
  quality: dpi === null ? o.quality : (o.quality ?? 80),
});

export const withQuality = (o: CompressOptions, quality: number | null): CompressOptions => ({
  ...o,
  quality,
  dpi: quality === null ? null : o.dpi,
});

/** "-73%", with a decimal below one percent. "0%" when nothing is saved. */
export function changeLabel(before: number, after: number): string {
  const saved = before > 0 ? (1 - after / before) * 100 : 0;
  if (saved < 0.05) return "0%";
  return `-${saved < 1 ? saved.toFixed(1) : Math.min(99, Math.round(saved))}%`;
}
