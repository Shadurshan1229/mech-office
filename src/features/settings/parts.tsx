import type { ReactNode } from "react";

/** Bordered group with a caption (Figma 136:3261). The lines between rows are gaps. */
export function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="flex w-full shrink-0 flex-col gap-px border border-border-default bg-border-default">
      <h2 className="t-mono-caps m-0 bg-bg-base px-4.5 py-3 text-text-secondary">{label}</h2>
      {children}
    </section>
  );
}

/** One setting: what it is, what it does, and its control (Figma 136:3264). */
export function Row({ title, hint, children }: { title: string; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-6 bg-bg-base px-4.5 py-3.5">
      <div className="flex min-w-0 flex-1 flex-col gap-0.75">
        <p className="t-label-lg m-0 text-text-primary">{title}</p>
        {hint && <p className="t-body-sm m-0 break-words text-text-secondary">{hint}</p>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}
