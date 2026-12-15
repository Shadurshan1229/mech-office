import { useEffect, useRef, useState } from "react";
import { Settings as SettingsIcon } from "lucide-react";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { Segmented } from "../components/Segmented";
import { useSettings } from "../store/settings";
import type { ThemePref } from "../types/settings";

const THEMES: { value: ThemePref; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

/**
 * "Settings" button, in the launcher toolbar or at the foot of the tool rail. Until the Settings screen lands (Phase 8) it opens a
 * small appearance panel so the theme can be switched and persisted.
 */
export function AppearanceMenu({ placement = "toolbar" }: { placement?: "toolbar" | "rail" }) {
  const rail = placement === "rail";
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const theme = useSettings((s) => s.settings.theme);
  const error = useSettings((s) => s.error);
  const update = useSettings((s) => s.update);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      {rail ? (
        <button
          type="button"
          aria-label="Settings"
          title="Settings"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="flex size-10 items-center justify-center text-icon-default transition-colors duration-150 hover:bg-bg-hover"
        >
          <Icon icon={SettingsIcon} size={18} />
        </button>
      ) : (
        <Button variant="ghost" icon={SettingsIcon} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          Settings
        </Button>
      )}
      {open && (
        <div
          className={`absolute z-10 flex w-70 flex-col gap-2.5 border border-border-default bg-bg-raised p-3.5 ${
            rail ? "bottom-0 left-full ml-3" : "top-full right-0 mt-1"
          }`}
        >
          <p className="t-mono-caps text-text-secondary">THEME</p>
          <Segmented label="Theme" value={theme} options={THEMES} onChange={(v) => void update("theme", v)} />
          {error && <p className="t-body-sm text-text-error">{error}</p>}
        </div>
      )}
    </div>
  );
}
