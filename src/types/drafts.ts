import { z } from "zod";

/** Text of the Markdown app that is not in its file yet. Stored in drafts.json (DATA_MODELS.md). */
export const DraftSchema = z.object({
  /** Null for a document that was never saved. */
  path: z.string().min(1).nullable(),
  name: z.string().min(1),
  text: z.string(),
  stamp: z.string().nullable(),
});
export type Draft = z.infer<typeof DraftSchema>;

/** Keeps the entries that are valid and drops the rest. */
export function parseDrafts(raw: unknown): Draft[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const parsed = DraftSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}
