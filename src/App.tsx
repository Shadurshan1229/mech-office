import { Launcher } from "./features/launcher/Launcher";
import { MOCK_SIGNATURES_SAVED } from "./features/launcher/mock";
import { Workspace } from "./features/pdf/workspace/Workspace";
import { formatBytes, pagesLabel } from "./lib/format";
import { zoomLabel } from "./lib/zoom";
import { AppShell } from "./shell/AppShell";
import { useFileDrop, useShortcuts } from "./shell/openFiles";
import { useThemeSync } from "./shell/theme";
import { flatten } from "./lib/pagePlan";
import { useBoards } from "./store/boards";
import { useActiveDocument, useDocuments, type OpenDocument } from "./store/documents";
import { useJob } from "./store/job";
import { splitParts } from "./store/saveActions";
import { useUi } from "./store/ui";

/** Title and status bar of the workspace, which depend on the tool. */
function useWorkspaceFrame(doc: OpenDocument | null) {
  const tool = useUi((s) => s.tool);
  const board = useBoards((s) => (doc ? s.boards[doc.docId] : undefined));
  const split = useBoards((s) => (doc ? s.splits[doc.docId] : undefined));
  const docs = useDocuments((s) => s.docs);
  const job = useJob((s) => s.job);
  if (!doc) return null;
  const title = `${doc.name}  -  MECH PDF`;
  const meta = `${pagesLabel(doc.pageCount)}   ·   ${formatBytes(doc.sizeBytes)}`;
  if (tool === "merge" && board) {
    const files = docs.filter((d) => board.plan.some((s) => s.docId === d.docId));
    const bytes = files.reduce((sum, d) => sum + d.sizeBytes, 0);
    return {
      title: "Merge  -  MECH PDF",
      path: `${files.length} ${files.length === 1 ? "FILE" : "FILES"} OPEN`,
      meta: `${pagesLabel(flatten(board.plan).length)}   ·   ${formatBytes(bytes)}`,
      right: `${board.selected.size} SELECTED`,
    };
  }
  if (tool === "split" && split) {
    const parts = splitParts(split, doc.pageCount).length;
    return { title, path: doc.path, meta, right: `${parts} ${parts === 1 ? "PART" : "PARTS"}` };
  }
  if (tool === "compress" && job?.tool === "compress" && job.docId === doc.docId && job.finishedAt && job.outputPaths[0]) {
    const time = job.finishedAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    return {
      title,
      path: job.outputPaths[0],
      meta: `${pagesLabel(doc.pageCount)}   ·   ${formatBytes(job.outputBytes)}`,
      right: `SAVED TO DISK ${time}   ·   ${zoomLabel(doc.zoom ?? 1)}`,
    };
  }
  return { title, path: doc.path, meta, right: `PDFIUM   ·   ${zoomLabel(doc.zoom ?? 1)}` };
}

/** Screen switch: launcher | workspace | settings (Phase 8). */
export default function App() {
  useThemeSync();
  useFileDrop();
  useShortcuts();
  const screen = useUi((s) => s.screen);
  const opening = useDocuments((s) => s.opening);
  const doc = useActiveDocument();

  const frame = useWorkspaceFrame(doc);

  if (screen === "workspace" && doc && frame) {
    return (
      <AppShell
        title={frame.title}
        status={{ path: opening ? "OPENING" : frame.path, meta: frame.meta, right: frame.right }}
      >
        <Workspace doc={doc} />
      </AppShell>
    );
  }

  return (
    <AppShell
      toolbarMeta={`${MOCK_SIGNATURES_SAVED} SIGNATURES SAVED`}
      status={{ path: opening ? "OPENING" : "READY", meta: "12 TOOLS · V1", right: "PDFIUM   ·   OFFLINE" }}
    >
      <Launcher />
    </AppShell>
  );
}
