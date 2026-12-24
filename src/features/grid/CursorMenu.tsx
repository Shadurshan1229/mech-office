import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import type { MenuEntry } from "../office/Menu";

/** A list of commands at the cursor, for a right click. */
export function CursorMenu({ x, y, entries, onClose }: { x: number; y: number; entries: MenuEntry[]; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const { width, height } = root.current!.getBoundingClientRect();
    setPlace({ left: Math.max(4, Math.min(x, window.innerWidth - width - 4)), top: Math.max(4, Math.min(y, window.innerHeight - height - 4)) });
  }, [x, y]);
  useEffect(() => {
    const away = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      const items = [...root.current!.querySelectorAll<HTMLButtonElement>("button:enabled")];
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowDown") items[(at + 1) % items.length]?.focus();
      else if (e.key === "ArrowUp") items[(at + items.length) % items.length || items.length - 1]?.focus();
      else if (e.key === "Enter" && at >= 0) items[at]!.click();
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("wheel", away, true);
    window.addEventListener("blur", onClose);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("wheel", away, true);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [onClose]);
  return (
    <div ref={root} role="menu" data-typing className="fixed z-40 flex min-w-52 flex-col border border-border-strong bg-bg-base py-1" style={place} onContextMenu={(e) => e.preventDefault()}>
      {entries.map((entry, i) =>
        entry === "line" ? (
          <span key={i} aria-hidden className="my-1 h-px shrink-0 bg-border-default" />
        ) : (
          <button
            key={entry.label}
            type="button"
            role="menuitem"
            disabled={entry.disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onClose();
              entry.run();
            }}
            className="t-body-sm flex h-7.5 shrink-0 items-center gap-2.5 px-3 text-left whitespace-nowrap text-text-secondary hover:bg-bg-hover focus:bg-bg-hover disabled:text-text-muted disabled:hover:bg-transparent"
          >
            {entry.icon && <Icon icon={entry.icon} className="shrink-0 text-icon-default" />}
            <span className="flex-1">{entry.label}</span>
            {entry.hint && <span className="t-mono-sm text-text-muted">{entry.hint}</span>}
          </button>
        ),
      )}
    </div>
  );
}
