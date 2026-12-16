import { z } from "zod";

/** The tabs of the last session. Stored in settings.json under `session` (DATA_MODELS.md). */
export const SessionSchema = z.object({
  paths: z.array(z.string().min(1)),
  /** Files of the Markdown app. */
  markdown: z.array(z.string().min(1)).default([]),
  /** The tab that was in front. Null when another screen was. */
  active: z.string().nullable(),
});
export type Session = z.infer<typeof SessionSchema>;

export const EMPTY_SESSION: Session = { paths: [], markdown: [], active: null };

export function parseSession(raw: unknown): Session {
  const parsed = SessionSchema.safeParse(raw);
  return parsed.success ? parsed.data : EMPTY_SESSION;
}
