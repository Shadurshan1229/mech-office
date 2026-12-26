import { useEffect } from "react";
import { FileX } from "lucide-react";
import { pagesLabel } from "../../lib/format";
import { stepZoom } from "../../lib/zoom";
import { IS_MAC } from "../../shell/platform";
import { activeDocument, useActiveDocument, useDocuments } from "../../store/documents";
import { useUi } from "../../store/ui";
import { Canvas } from "../pdf/workspace/Canvas";
import { Message } from "./Message";

/** The same page view as in the app, without its tools. */
export function PdfPreview({ path, onFacts }: { path: string; onFacts: (facts: string) => void }) {
  const doc = useActiveDocument();
  const error = useUi((s) => s.notice);
  const pages = doc?.pageCount;

  useEffect(() => {
    void useDocuments.getState().preview(path);
  }, [path]);
  useEffect(() => {
    if (pages) onFacts(pagesLabel(pages));
  }, [pages, onFacts]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const front = activeDocument();
      if (!front || !(IS_MAC ? e.metaKey : e.ctrlKey)) return;
      const zoom = front.zoom ?? 1;
      const next = e.key === "+" || e.key === "=" ? stepZoom(zoom, 1) : e.key === "-" ? stepZoom(zoom, -1) : e.key === "0" ? 1 : null;
      if (next === null) return;
      e.preventDefault();
      useDocuments.getState().setZoom(front.docId, next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (error) return <Message icon={FileX} title="This PDF cannot be shown" text={error} error />;
  return doc ? <Canvas key={doc.docId} doc={doc} links /> : <div className="flex-1 bg-bg-raised" />;
}
