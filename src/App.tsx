import { MotionConfig } from "framer-motion";
import { Launcher } from "./features/launcher/Launcher";
import { ImagesToPdf } from "./features/pdf/tools/images-convert/ImagesToPdf";
import { Workspace } from "./features/pdf/workspace/Workspace";
import { SettingsScreen } from "./features/settings/SettingsScreen";
import { PDFIUM_VERSION } from "./lib/about";
import { useAppFolder } from "./features/settings/appInfo";
import { formatBytes, pagesLabel } from "./lib/format";
import { zoomLabel } from "./lib/zoom";
import { CrashGuard } from "./shell/CrashGuard";
import { DoneToast } from "./shell/DoneToast";
import { AppShell } from "./shell/AppShell";
import { useFileDrop, useMissingFiles, useOpenWith } from "./shell/openFiles";
import { useShortcuts } from "./shell/shortcuts";
import { useToolKeys } from "./features/launcher/useToolKeys";
import { useThemeSync } from "./shell/theme";
import { flatten } from "./lib/pagePlan";
import { useBoards } from "./store/boards";
import { useActiveDocument, useDocuments, type OpenDocument } from "./store/documents";
import { useExtractImages } from "./store/extractImages";
import { useImageBoard } from "./store/imageBoard";
import { useJob } from "./store/job";
import { filterImages } from "./lib/images";
import { splitParts } from "./store/saveActions";
import { useSign } from "./store/sign";
import { useSignatures } from "./store/signatures";
import { useUi } from "./store/ui";

/** Title and status bar of the workspace, which depend on the tool. */
function useWorkspaceFrame(doc: OpenDocument | null) {
  const tool = useUi((s) => s.tool);
  const board = useBoards((s) => (doc ? s.boards[doc.docId] : undefined));
  const split = useBoards((s) => (doc ? s.splits[doc.docId] : undefined));
  const docs = useDocuments((s) => s.docs);
  const job = useJob((s) => s.job);
  const extraction = useExtractImages((s) => (doc ? s.docs[doc.docId] : undefined));
  const placed = useSign((s) => (doc ? (s.placements[doc.docId]?.length ?? 0) : 0));
  const everyPage = useSign((s) => s.options.everyPage);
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
  if (tool === "extract-images" && extraction && !("error" in extraction)) {
    const { images, filter, off } = extraction;
    const selected = filterImages(images, filter).shown.filter((i) => !off.has(i.id)).length;
    return { title, path: doc.path, meta, right: `${selected} OF ${images.length} SELECTED` };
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
  if (tool === "sign") {
    const count = placed * (everyPage ? doc.pageCount : 1);
    return {
      title,
      path: doc.path,
      meta: `PAGE ${doc.page + 1} / ${doc.pageCount}   ·   ${formatBytes(doc.sizeBytes)}`,
      right: `${count} ${count === 1 ? "SIGNATURE" : "SIGNATURES"} PLACED   ·   ${zoomLabel(doc.zoom ?? 1)}`,
    };
  }
  return { title, path: doc.path, meta, right: `PDFIUM   ·   ${zoomLabel(doc.zoom ?? 1)}` };
}

/** Images to PDF has no document behind it, so it gets its own frame. */
function ImagesScreen() {
  const images = useImageBoard((s) => s.images);
  const bytes = images.reduce((sum, i) => sum + (i.file?.sizeBytes ?? 0), 0);
  return (
    <AppShell
      title="Images to PDF  -  MECH PDF"
      status={{
        path: `${images.length} ${images.length === 1 ? "IMAGE" : "IMAGES"}`,
        meta: formatBytes(bytes),
        right: "PDFIUM   ·   NO UPLOAD",
      }}
    >
      <ImagesToPdf />
    </AppShell>
  );
}

function useSettingsStatus() {
  const folder = useAppFolder();
  return { path: folder ?? "", meta: "SETTINGS SAVED AUTOMATICALLY", right: `PDFIUM ${PDFIUM_VERSION}` };
}

/** Screen switch: launcher | workspace | images | settings. */
function Screen() {
  useThemeSync();
  useFileDrop();
  useOpenWith();
  useShortcuts();
  useToolKeys();
  useMissingFiles();
  const screen = useUi((s) => s.screen);
  const opening = useDocuments((s) => s.opening);
  const doc = useActiveDocument();

  const frame = useWorkspaceFrame(doc);
  const settingsStatus = useSettingsStatus();
  const saved = useSignatures((s) => s.list.length);

  if (screen === "images") return <ImagesScreen />;
  if (screen === "settings") {
    return (
      <AppShell title="Settings  -  MECH OFFICE" status={settingsStatus}>
        <SettingsScreen />
      </AppShell>
    );
  }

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
      toolbarMeta={`${saved} ${saved === 1 ? "SIGNATURE" : "SIGNATURES"} SAVED`}
      status={{ path: opening ? "OPENING" : "READY", meta: "12 TOOLS · V1", right: "PDFIUM   ·   NO UPLOAD" }}
    >
      <Launcher />
    </AppShell>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <CrashGuard>
        <Screen />
      </CrashGuard>
      <DoneToast />
    </MotionConfig>
  );
}
