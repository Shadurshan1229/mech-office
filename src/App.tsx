import { lazy, Suspense, useMemo, type ComponentProps } from "react";
import { MotionConfig } from "framer-motion";
import { Home } from "./features/home/Home";
import { Launcher } from "./features/launcher/Launcher";
import { OfficeLayer } from "./features/office/OfficeLayer";
import { officeFrame } from "./features/office/officeStatus";
import { ImagesToPdf } from "./features/pdf/tools/images-convert/ImagesToPdf";
import { Workspace } from "./features/pdf/workspace/Workspace";
import { SettingsScreen } from "./features/settings/SettingsScreen";
import { versionLabel } from "./lib/about";
import { useAppFolder, useAppVersion } from "./lib/appInfo";
import { formatBytes, pagesLabel } from "./lib/format";
import { countWords, wordsLabel } from "./lib/words";
import { zoomLabel } from "./lib/zoom";
import { CrashGuard } from "./shell/CrashGuard";
import { DoneToast } from "./shell/DoneToast";
import { AppShell } from "./shell/AppShell";
import { useCloseGuard, useFileDrop, useMissingFiles, useOpenWith } from "./shell/openFiles";
import { useShortcuts } from "./shell/shortcuts";
import { useToolKeys } from "./features/launcher/useToolKeys";
import { useThemeSync } from "./shell/theme";
import { flatten } from "./lib/pagePlan";
import { useBoards } from "./store/boards";
import { useActiveDocument, useDocuments, type OpenDocument } from "./store/documents";
import { useExtractImages } from "./store/extractImages";
import { useImageBoard } from "./store/imageBoard";
import { useJob } from "./store/job";
import { isDirty, useMarkdown, type MarkdownDoc } from "./store/markdown";
import { filterImages } from "./lib/images";
import { splitParts } from "./store/saveActions";
import { useOffice } from "./store/office";
import { useSign } from "./store/sign";
import { useSignatures } from "./store/signatures";
import { useSettings } from "./store/settings";
import { useUi } from "./store/ui";
import { useUpdates } from "./store/updates";

// The editor is large. It loads when it is needed.
const MarkdownScreen = lazy(() => import("./features/markdown/MarkdownScreen").then((m) => ({ default: m.MarkdownScreen })));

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
  return { title, path: doc.path, meta, right: `PAGE ${doc.page + 1} / ${doc.pageCount}   ·   ${zoomLabel(doc.zoom ?? 1)}` };
}

/** Where finished files go, for the status bar. */
function useSavesTo(): string {
  const to = useSettings((s) => s.settings.saveLocation);
  return to === "ask" ? "ASKS WHERE TO SAVE" : to === "next-to-original" ? "SAVES NEXT TO THE ORIGINAL" : `SAVES TO ${to}`;
}

/** "UP TO DATE · 0.2.1 BETA" */
function useVersionLabel(): string {
  const version = useAppVersion();
  const { status, version: newer } = useUpdates();
  const news = newer ? `${newer} AVAILABLE` : status === "latest" ? "UP TO DATE" : null;
  return [news, version && versionLabel(version)].filter(Boolean).join("   ·   ");
}

type Frame = ComponentProps<typeof AppShell>;

/** Images to PDF has no document behind it, so it gets its own frame. */
function useImagesFrame(): Frame {
  const images = useImageBoard((s) => s.images);
  const savesTo = useSavesTo();
  const bytes = images.reduce((sum, i) => sum + (i.file?.sizeBytes ?? 0), 0);
  return {
    title: "Images to PDF  -  MECH PDF",
    status: {
      path: `${images.length} ${images.length === 1 ? "IMAGE" : "IMAGES"}`,
      meta: formatBytes(bytes),
      right: savesTo,
    },
    children: <ImagesToPdf />,
  };
}

function useMarkdownFrame(doc: MarkdownDoc | null): Frame | null {
  const text = doc?.text;
  const facts = useMemo(() => (text === undefined ? "" : wordsLabel(countWords(text))), [text]);
  if (!doc) return null;
  const state = isDirty(doc) ? "NOT SAVED" : doc.path ? "SAVED" : "NEW DOCUMENT";
  return {
    title: `${doc.name}  -  MECH MARKDOWN`,
    status: { path: doc.path ?? "NOT A FILE YET", meta: facts, right: state },
    children: (
      <Suspense fallback={null}>
        <MarkdownScreen doc={doc} />
      </Suspense>
    ),
  };
}

function useSettingsStatus() {
  const folder = useAppFolder();
  return { path: folder ?? "", meta: "SETTINGS SAVED AUTOMATICALLY", right: useVersionLabel() };
}

/** Screen switch: home | launcher (the PDF app) | workspace | images | markdown | office | settings. */
function useFrame(): Frame {
  const screen = useUi((s) => s.screen);
  const opening = useDocuments((s) => s.opening);
  const doc = useActiveDocument();

  const frame = useWorkspaceFrame(doc);
  const settingsStatus = useSettingsStatus();
  const saved = useSignatures((s) => s.list.length);
  const savesTo = useSavesTo();
  const versionLabel = useVersionLabel();
  const images = useImagesFrame();
  const markdown = useMarkdownFrame(useMarkdown((s) => (screen === "markdown" && s.docs.find((d) => d.id === s.activeId)) || null));
  const office = useOffice((s) => s.docs.find((d) => d.id === s.activeId));
  const texts = useMarkdown((s) => s.docs.length) + useOffice((s) => s.docs.length);
  const files = useDocuments((s) => s.docs.filter((d) => !d.hidden).length) + texts;

  if (screen === "images") return images;
  if (screen === "markdown" && markdown) return markdown;
  // The document itself is in the OfficeLayer, which is always there.
  if (screen === "office" && office) return { ...officeFrame(office), children: null };
  if (screen === "settings") return { title: "Settings  -  MECH OFFICE", status: settingsStatus, children: <SettingsScreen /> };

  if (screen === "workspace" && doc && frame) {
    return {
      title: frame.title,
      status: { path: opening ? "OPENING" : frame.path, meta: frame.meta, right: frame.right },
      children: <Workspace doc={doc} />,
    };
  }

  const openFiles = files === 0 ? "NO FILES OPEN" : `${files} ${files === 1 ? "FILE" : "FILES"} OPEN`;
  const status = { path: opening ? "OPENING" : openFiles, meta: savesTo, right: versionLabel };
  if (screen === "home") return { status, children: <Home /> };
  return {
    title: "MECH PDF",
    toolbarMeta: `${saved} ${saved === 1 ? "SIGNATURE" : "SIGNATURES"} SAVED`,
    status,
    children: <Launcher />,
  };
}

function Screen() {
  useThemeSync();
  useFileDrop();
  useOpenWith();
  useShortcuts();
  useToolKeys();
  useMissingFiles();
  useCloseGuard();
  const { children, ...frame } = useFrame();
  return (
    <AppShell {...frame}>
      {children}
      <OfficeLayer />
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
