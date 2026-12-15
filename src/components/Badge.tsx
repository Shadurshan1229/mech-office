import type { ReactNode } from "react";

type Tone = "positive" | "neutral";

/** Mono caps chip with an optional 6 px status square (e.g. LOCAL · NO UPLOAD). */
export function Badge({ children, dot, tone }: { children: ReactNode; dot?: Tone; tone?: "success" }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 px-2 ${
        tone === "success" ? "border border-border-success bg-bg-success-subtle py-0.5" : "bg-bg-hover py-0.75"
      }`}>
      {dot && <span className={`size-1.5 shrink-0 ${dot === "positive" ? "bg-data-positive" : "bg-data-neutral"}`} />}
      <span className={`t-mono-caps whitespace-nowrap ${tone === "success" ? "text-text-success" : "text-text-secondary"}`}>{children}</span>
    </span>
  );
}
