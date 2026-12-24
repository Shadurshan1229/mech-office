import { useEffect, type ReactNode } from "react";
import { FilePlus, FolderOpen, Save, Share, type LucideIcon } from "lucide-react";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { pickOffice } from "../../shell/openFiles";
import { IS_MAC } from "../../shell/platform";
import { isUnsaved, useOffice, type OfficeDoc } from "../../store/office";

/** Ctrl or Cmd with S, Shift S, N and E. Before the editor sees them, because some of them mean something to it. */
export function useOfficeKeys(doc: OfficeDoc, active: boolean, onExport: () => void): void {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(IS_MAC ? e.metaKey : e.ctrlKey) || e.altKey || document.querySelector("dialog[open]")) return;
      const { save, create } = useOffice.getState();
      const key = e.key.toLowerCase();
      if (key === "s") void (e.repeat || save(doc.id, e.shiftKey));
      else if (key === "n" && !e.shiftKey) void (e.repeat || create(doc.app));
      else if (key === "e" && !e.shiftKey) onExport();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [doc.id, doc.app, active, onExport]);
}

/** New, Open, Save and Export, the same in Write, Grid and Deck. */
export function OfficeBar({ doc, onExport, children, primary }: { doc: OfficeDoc; onExport: () => void; children?: ReactNode; primary?: ReactNode }) {
  const { create, save } = useOffice.getState();
  return (
    <div className="flex shrink-0 items-center gap-1 bg-bg-base px-1.5 py-1">
      <Button variant="ghost" icon={FilePlus} onClick={() => create(doc.app)}>
        New
      </Button>
      <Button variant="ghost" icon={FolderOpen} onClick={() => void pickOffice(doc.app)}>
        Open
      </Button>
      {children}
      <span className="flex-1" />
      <Button
        variant="secondary"
        icon={Save}
        disabled={doc.copy !== null && !isUnsaved(doc)}
        title={doc.copy === null && doc.source !== null ? "Saves a copy. The file you opened stays as it is." : undefined}
        onClick={() => void save(doc.id)}
      >
        {doc.copy === null && doc.source !== null ? "Save a copy" : "Save"}
      </Button>
      <Button variant={primary ? "secondary" : "signal"} icon={Share} onClick={onExport}>
        Export
      </Button>
      {primary}
    </div>
  );
}

/** Row of tools under the bar (Figma 77:985). It wraps when the window is narrow. */
export function ToolRow({ children, label = "Format" }: { children: ReactNode; label?: string }) {
  return (
    <div role="toolbar" aria-label={label} className="flex shrink-0 flex-wrap items-center gap-0.5 bg-bg-base px-3 py-1">
      {children}
    </div>
  );
}

export const ToolSep = () => <span aria-hidden className="mx-1.5 h-5 w-px shrink-0 bg-border-default" />;

/** Square tool. Pressed = inverse fill (Figma 77:985). */
export function ToolButton({
  label,
  icon,
  onClick,
  pressed,
  disabled,
  hint,
}: {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  hint?: string | null;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={disabled && hint ? `${label}: ${hint}` : label}
      disabled={disabled}
      // The document keeps its focus and selection.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`flex size-8 shrink-0 items-center justify-center transition-colors duration-150 disabled:text-icon-muted disabled:hover:bg-transparent ${
        pressed ? "bg-bg-inverse text-text-inverse" : "text-icon-default hover:bg-bg-hover"
      }`}
    >
      <Icon icon={icon} />
    </button>
  );
}
