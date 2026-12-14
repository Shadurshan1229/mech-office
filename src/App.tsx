import { AppShell } from "./shell/AppShell";
import { useThemeSync } from "./shell/theme";

export default function App() {
  useThemeSync();
  return (
    <AppShell status={{ path: "READY" }}>
      <div className="flex-1 bg-bg-raised" />
    </AppShell>
  );
}
