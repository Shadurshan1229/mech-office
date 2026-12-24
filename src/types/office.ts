import { z } from "zod";

/** The open documents of Write, Grid and Deck. Stored in drafts.json under `office` (DATA_MODELS.md). */
export const OfficeTabSchema = z.object({
  id: z.uuid(),
  app: z.enum(["write", "grid", "deck"]),
  name: z.string().min(1),
  /** The file that was opened. It is never written to. */
  source: z.string().min(1).nullable(),
  /** The file that this app made for it. */
  copy: z.string().min(1).nullable(),
  /** Belongs to `copy`. */
  stamp: z.string().nullable(),
  /** There is unsaved work in the drafts folder, under the id. */
  draft: z.boolean(),
  front: z.boolean(),
});
export type OfficeTab = z.infer<typeof OfficeTabSchema>;

/** Keeps the entries that are valid and drops the rest. */
export function parseOfficeTabs(raw: unknown): OfficeTab[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const parsed = OfficeTabSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}
