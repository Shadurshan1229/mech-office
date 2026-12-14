import type { ReactNode } from "react";

type Tone = "positive" | "neutral";

/** Mono caps chip with an optional 6 px status square (e.g. LOCAL · OFFLINE). */
export function Badge({ children, dot, className = "" }: { children: ReactNode; dot?: Tone; className?: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 bg-bg-hover px-2 py-0.75 ${className}`}>
      {dot && <span className={`size-1.5 shrink-0 ${dot === "positive" ? "bg-data-positive" : "bg-data-neutral"}`} />}
      <span className="t-mono-caps whitespace-nowrap text-text-secondary">{children}</span>
    </span>
  );
}
