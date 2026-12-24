import { Component, lazy, Suspense, type ComponentType, type ReactNode } from "react";
import { FileX } from "lucide-react";
import type { OfficeApp } from "../../lib/officeFile";
import { useOffice, type OfficeDoc } from "../../store/office";
import { useUi } from "../../store/ui";
import { Message } from "../preview/Message";
import { catchLinks } from "./links";

catchLinks();

/** `active` is false while another tab or screen is in front. The editor stays as it is, with its undo steps. */
export type EditorProps = { doc: OfficeDoc; active: boolean };

// The editors are large. Each one loads when it is needed.
const EDITORS: Record<OfficeApp, ComponentType<EditorProps>> = {
  write: lazy(() => import("../write/WriteScreen").then((m) => ({ default: m.WriteScreen }))),
  grid: lazy(() => import("../grid/GridScreen").then((m) => ({ default: m.GridScreen }))),
  deck: lazy(() => import("../deck/DeckScreen").then((m) => ({ default: m.DeckScreen }))),
};

/** An editor that fails takes only its own tab with it. */
class EditorGuard extends Component<{ children: ReactNode }, { error: string | null }> {
  override state = { error: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }

  override render() {
    if (this.state.error === null) return this.props.children;
    return <Message icon={FileX} title="This document stopped working" text={`Your file is not affected. ${this.state.error}`} error />;
  }
}

/** The open documents of Write, Grid and Deck. They lie on top of each other, and the one in front is shown. */
export function OfficeLayer() {
  const docs = useOffice((s) => s.docs);
  const activeId = useOffice((s) => s.activeId);
  const front = useUi((s) => s.screen === "office");
  return docs
    .filter((d) => d.live)
    .map((doc) => {
      const Editor = EDITORS[doc.app];
      const active = front && doc.id === activeId;
      return (
        <div key={doc.id} inert={!active} className={`absolute inset-0 flex ${active ? "z-10 bg-bg-base" : "invisible"}`}>
          <EditorGuard>
            <Suspense fallback={null}>
              <Editor doc={doc} active={active} />
            </Suspense>
          </EditorGuard>
        </div>
      );
    });
}
