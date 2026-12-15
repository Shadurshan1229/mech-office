export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 4;

const STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];

/** Keeps zoom in range and on whole percents. */
export function clampZoom(zoom: number): number {
  return Math.round(Math.min(Math.max(zoom, MIN_ZOOM), MAX_ZOOM) * 100) / 100;
}

/** The next step up (1) or down (-1) from any zoom, including in-between values. */
export function stepZoom(zoom: number, direction: 1 | -1): number {
  const next = direction === 1 ? STEPS.find((s) => s > zoom + 0.001) : STEPS.findLast((s) => s < zoom - 0.001);
  return next ?? clampZoom(zoom);
}

export const zoomLabel = (zoom: number) => `${Math.round(zoom * 100)}%`;
