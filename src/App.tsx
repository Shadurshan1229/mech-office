import { Launcher } from "./features/launcher/Launcher";
import { MOCK_SIGNATURES_SAVED } from "./features/launcher/mock";
import { AppShell } from "./shell/AppShell";
import { useThemeSync } from "./shell/theme";
import { useUi } from "./store/ui";

/** Screen switch: launcher | workspace (Phase 2) | settings (Phase 8). */
export default function App() {
  useThemeSync();
  const screen = useUi((s) => s.screen);

  return (
    <AppShell
      toolbarMeta={`${MOCK_SIGNATURES_SAVED} SIGNATURES SAVED`}
      status={{ path: "READY", meta: "12 TOOLS · V1", right: "PDFIUM · QPDF   ·   OFFLINE" }}
    >
      {screen === "launcher" && <Launcher />}
    </AppShell>
  );
}
