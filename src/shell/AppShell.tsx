import type { ReactNode } from "react";
import { TitleBar } from "./TitleBar";
import { Toolbar } from "./Toolbar";
import { StatusBar } from "./StatusBar";

/**
 * Window frame: title bar, toolbar, screen, status bar.
 * Dividers are 1 px gaps over --border-default, so no element carries a one-side border.
 */
export function AppShell({
  children,
  toolbarMeta,
  status,
}: {
  children: ReactNode;
  toolbarMeta?: string;
  status: { path: string; meta?: string; right?: string };
}) {
  return (
    <div className="flex h-full flex-col gap-px bg-border-default">
      <TitleBar />
      <Toolbar meta={toolbarMeta} />
      <main className="flex min-h-0 flex-1 bg-bg-base">{children}</main>
      <StatusBar {...status} />
    </div>
  );
}
