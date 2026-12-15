import { z } from "zod";

/** Counters for the launcher card. Stored in settings.json under `week` (DATA_MODELS.md). */
export const WeekStatsSchema = z.object({
  /** Monday of the week, local time: "2026-12-14". */
  weekStart: z.iso.date(),
  filesProcessed: z.number().int().nonnegative(),
  /** Size of the files that were compressed, before and how much of it went away. */
  compressedBytes: z.number().nonnegative(),
  savedBytes: z.number().nonnegative(),
});
export type WeekStats = z.infer<typeof WeekStatsSchema>;

export function mondayOf(now: Date): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export const emptyWeek = (now = new Date()): WeekStats => ({
  weekStart: mondayOf(now),
  filesProcessed: 0,
  compressedBytes: 0,
  savedBytes: 0,
});

export function parseWeekStats(raw: unknown): WeekStats {
  const parsed = WeekStatsSchema.safeParse(raw);
  return parsed.success ? parsed.data : emptyWeek();
}

/** The same counters, or zeros if they are from another week. */
export const thisWeek = (stats: WeekStats, now = new Date()): WeekStats =>
  stats.weekStart === mondayOf(now) ? stats : emptyWeek(now);
