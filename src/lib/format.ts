/** Sizes as shown in the UI: "920 KB", "4.8 MB", "1.2 GB". Decimal units, like Finder and Explorer's rounding. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "-";
  if (bytes < 1000) return `${Math.round(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1000;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  const digits = v >= 100 || i === 0 ? 0 : 1;
  return `${v.toFixed(digits)} ${units[i]}`;
}

/** Short age for list meta: NOW, 5M, 2H, YESTERDAY, 3D, 1W, then a date. */
export function formatAge(iso: string, now: Date = new Date()): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "-";
  const mins = Math.floor((now.getTime() - t) / 60_000);
  if (mins < 1) return "NOW";
  if (mins < 60) return `${mins}M`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}H`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "YESTERDAY";
  if (days < 7) return `${days}D`;
  if (days < 35) return `${Math.floor(days / 7)}W`;
  return new Date(t).toISOString().slice(0, 10);
}

/** Last part of a Windows or macOS path. */
export const fileName = (path: string): string => path.split(/[\\/]/).pop() || path;

export const pagesLabel = (n: number): string => `${n} ${n === 1 ? "PAGE" : "PAGES"}`;

/** Page size in millimetres, from PDF points: "210 x 297 mm". */
export function formatPageSize([w, h]: [number, number]): string {
  const mm = (pt: number) => Math.round((pt / 72) * 25.4);
  return `${mm(w)} x ${mm(h)} mm`;
}
