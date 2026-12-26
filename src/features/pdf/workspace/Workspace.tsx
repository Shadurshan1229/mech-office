import { formatBytes, formatPageSize } from "../../../lib/format";
import type { OpenDocument } from "../../../store/documents";
import { useUi } from "../../../store/ui";
import { CompressTool } from "../tools/compress/CompressTool";
import { ExtractImagesTool } from "../tools/extract-images/ExtractImagesTool";
import { PagesToImagesTool } from "../tools/images-convert/PagesToImagesTool";
import { MergeTool } from "../tools/merge-organize/MergeTool";
import { SignTool } from "../tools/sign/SignTool";
import { SplitTool } from "../tools/split/SplitTool";
import { Canvas } from "./Canvas";
import { MissingFile } from "./MissingFile";
import { ThumbColumn } from "./ThumbColumn";
import { ToolRail } from "./ToolRail";

/** File facts, shown while no tool is active (Figma 129:1138). */
function Inspector({ doc }: { doc: OpenDocument }) {
  const facts: [string, string][] = [
    ["Pages", String(doc.pageCount)],
    ["File size", formatBytes(doc.sizeBytes)],
    ["Page size", formatPageSize(doc.pageSizes[doc.page]!)],
  ];
  return (
    <aside className="flex w-80 shrink-0 flex-col gap-4.5 overflow-hidden bg-bg-base p-4.5" aria-label="Document details">
      <header className="flex flex-col gap-1">
        <h2 className="t-display-sm m-0 text-text-primary">Document</h2>
        <p className="t-mono-caps text-text-secondary">RUNS LOCALLY · NO UPLOAD</p>
      </header>
      <dl className="m-0 flex flex-col gap-2">
        {facts.map(([label, value]) => (
          <div key={label} className="flex items-center py-0.5">
            <dt className="t-label-md flex-1 text-text-secondary">{label}</dt>
            <dd className="t-mono-sm m-0 text-text-primary">{value}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}

/** Tool rail, then the viewer or the active tool with its own inspector. */
export function Workspace({ doc }: { doc: OpenDocument }) {
  const tool = useUi((s) => s.tool);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-px bg-border-default">
      <MissingFile doc={doc} />
      <div className="flex min-h-0 min-w-0 flex-1 gap-px bg-border-default">
        <ToolRail />
        {tool === "pages" && (
          <>
            <ThumbColumn key={`thumbs-${doc.docId}`} doc={doc} />
            <Canvas key={doc.docId} doc={doc} links />
            <Inspector doc={doc} />
          </>
        )}
        {tool === "merge" && <MergeTool key={`merge-${doc.docId}`} docId={doc.docId} />}
        {tool === "compress" && <CompressTool key={`compress-${doc.docId}`} doc={doc} />}
        {tool === "sign" && <SignTool key={`sign-${doc.docId}`} doc={doc} />}
        {tool === "extract-images" && <ExtractImagesTool key={`images-${doc.docId}`} doc={doc} />}
        {tool === "pdf-to-images" && <PagesToImagesTool key={`to-images-${doc.docId}`} doc={doc} />}
        {tool === "split" && <SplitTool doc={doc} />}
      </div>
    </div>
  );
}
