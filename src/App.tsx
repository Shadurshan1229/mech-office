import { Launcher } from "./features/launcher/Launcher";
import { MOCK_SIGNATURES_SAVED } from "./features/launcher/mock";
import { Workspace } from "./features/pdf/workspace/Workspace";
import { formatBytes, pagesLabel } from "./lib/format";
import { zoomLabel } from "./lib/zoom";
import { AppShell } from "./shell/AppShell";
import { useFileDrop, useShortcuts } from "./shell/openFiles";
import { useThemeSync } from "./shell/theme";
import { useActiveDocument, useDocuments } from "./store/documents";
import { useUi } from "./store/ui";

/** Screen switch: launcher | workspace | settings (Phase 8). */
export default function App() {
  useThemeSync();
  useFileDrop();
  useShortcuts();
  const screen = useUi((s) => s.screen);
  const opening = useDocuments((s) => s.opening);
  const doc = useActiveDocument();

  if (screen === "workspace" && doc) {
    return (
      <AppShell
        title={`${doc.name}  -  MECH PDF`}
        status={{
          path: opening ? "OPENING" : doc.path,
          meta: `${pagesLabel(doc.pageCount)}   ·   ${formatBytes(doc.sizeBytes)}`,
          right: `PDFIUM   ·   ${zoomLabel(doc.zoom ?? 1)}`,
        }}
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
