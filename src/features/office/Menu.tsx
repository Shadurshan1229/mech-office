import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { Icon } from "../../components/Icon";

/** A button that opens a panel under itself. The panel closes on a choice, a click elsewhere and Escape. */
export function Popover({
  label,
  icon,
  text,
  disabled,
  align = "left",
  mark,
  children,
}: {
  label: string;
  icon?: LucideIcon;
  text?: string;
  disabled?: boolean;
  align?: "left" | "right";
  /** A colour under the icon: the one of the text at the cursor. */
  mark?: string | null;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);
  return (
    <span ref={root} className="relative shrink-0">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        title={label}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen(!open)}
        className={`flex h-8 items-center gap-1 px-2 transition-colors duration-150 disabled:text-icon-muted disabled:hover:bg-transparent ${
          open ? "bg-bg-hover text-text-primary" : "text-icon-default hover:bg-bg-hover"
        }`}
      >
        {icon && (
          <span className="flex flex-col items-center gap-0.5">
            <Icon icon={icon} />
            {mark !== undefined && <ColorBar color={mark} />}
          </span>
        )}
        {text && <span className="t-label-lg text-text-secondary">{text}</span>}
        <Icon icon={ChevronDown} size={12} />
      </button>
      {open && (
        <div className={`absolute top-full z-30 mt-1 border border-border-strong bg-bg-base ${align === "right" ? "right-0" : "left-0"}`}>
          {children(() => setOpen(false))}
        </div>
      )}
    </span>
  );
}

function ColorBar({ color }: { color: string | null }) {
  return <span aria-hidden className="h-0.75 w-4 border border-border-default" ref={(el) => void (el && (el.style.background = color ?? ""))} />;
}

export type MenuEntry = { label: string; icon?: LucideIcon; run: () => void; disabled?: boolean; hint?: string | null; checked?: boolean } | "line";

/** A list of commands under a button. */
export function Menu({ entries, ...button }: { label: string; icon?: LucideIcon; text?: string; align?: "left" | "right"; disabled?: boolean; entries: MenuEntry[] }) {
  return (
    <Popover {...button}>
      {(close) => (
        <div role="menu" className="flex max-h-[70vh] min-w-52 flex-col overflow-y-auto py-1">
          {entries.map((entry, i) =>
            entry === "line" ? (
              <span key={i} aria-hidden className="my-1 h-px shrink-0 bg-border-default" />
            ) : (
              <button
                key={entry.label}
                type="button"
                role="menuitem"
                disabled={entry.disabled}
                title={entry.disabled ? (entry.hint ?? undefined) : undefined}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  close();
                  entry.run();
                }}
                className={`t-body-sm flex h-8 shrink-0 items-center gap-2.5 px-3 text-left whitespace-nowrap hover:bg-bg-hover disabled:text-text-muted disabled:hover:bg-transparent ${
                  entry.checked ? "bg-bg-signal-subtle text-text-primary" : "text-text-secondary"
                }`}
              >
                {entry.icon ? <Icon icon={entry.icon} className="shrink-0 text-icon-default" /> : null}
                {entry.label}
              </button>
            ),
          )}
        </div>
      )}
    </Popover>
  );
}

const ROWS = 8;
const COLUMNS = 10;

/** Picks the size of a new table by pointing at it. */
export function TableMenu({ icon, disabled, onPick }: { icon: LucideIcon; disabled?: boolean; onPick: (rows: number, columns: number) => void }) {
  const [size, setSize] = useState<[number, number]>([0, 0]);
  return (
    <Popover label="Insert a table" icon={icon} disabled={disabled}>
      {(close) => (
        <div className="flex flex-col gap-2 p-3" onPointerLeave={() => setSize([0, 0])}>
          <div className="grid grid-cols-10 gap-0.5">
            {Array.from({ length: ROWS * COLUMNS }, (_, i) => {
              const row = Math.floor(i / COLUMNS) + 1;
              const column = (i % COLUMNS) + 1;
              return (
                <button
                  key={i}
                  type="button"
                  aria-label={`${column} by ${row}`}
                  onPointerEnter={() => setSize([row, column])}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    close();
                    onPick(row, column);
                  }}
                  className={`size-5 border ${row <= size[0] && column <= size[1] ? "border-border-signal bg-bg-signal-subtle" : "border-border-default bg-bg-raised"}`}
                />
              );
            })}
          </div>
          <span className="t-mono-caps text-text-secondary">{size[0] ? `${size[1]} × ${size[0]}` : "COLUMNS × ROWS"}</span>
        </div>
      )}
    </Popover>
  );
}
