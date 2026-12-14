import { useThemeSync } from "./shell/theme";

export default function App() {
  useThemeSync();
  return (
    <div className="bg-bg-raised text-text-primary p-4">
      <p className="t-display-lg">MECH Office</p>
    </div>
  );
}
