import type { ReactNode } from "react";

/** Inspector frame for a tool: title, scrolling options, and the action pinned at the bottom. */
export function ToolInspector({
  title,
  hint,
  children,
  footer,
}: {
  title: string;
  hint: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <aside className="flex w-80 shrink-0 flex-col bg-bg-base" aria-label={title}>
      <div className="flex min-h-0 flex-1 flex-col gap-4.5 overflow-y-auto p-4.5">
        <header className="flex flex-col gap-1">
          <h2 className="t-display-sm m-0 text-text-primary">{title}</h2>
          <p className="t-mono-caps text-text-muted">{hint}</p>
        </header>
        {children}
      </div>
      <div className="flex shrink-0 flex-col gap-2 px-4.5 pt-2 pb-4.5">{footer}</div>
    </aside>
  );
}

export function InspectorSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="t-mono-caps m-0 text-text-muted">{label}</h3>
      {children}
    </section>
  );
}
