import type { LucideIcon } from "lucide-react";
import { Popover } from "./Menu";

/**
 * Colours for the content of documents. They are written into the file, so they are the same in
 * both themes and are no design tokens (ADR-021). First the brand, then greys, then five shades of eight hues.
 */
export const DOCUMENT_COLORS = [
  "#1D1A19", "#FF5B24", "#3A3330", "#8C7D76", "#D4C8C2", "#F9F2EE", "#000000", "#FFFFFF",
  "#7F1D1D", "#7C2D12", "#713F12", "#14532D", "#134E4A", "#1E3A8A", "#4C1D95", "#831843",
  "#DC2626", "#EA580C", "#CA8A04", "#16A34A", "#0D9488", "#2563EB", "#7C3AED", "#DB2777",
  "#F87171", "#FB923C", "#FACC15", "#4ADE80", "#2DD4BF", "#60A5FA", "#A78BFA", "#F472B6",
  "#FECACA", "#FED7AA", "#FEF08A", "#BBF7D0", "#99F6E4", "#BFDBFE", "#DDD6FE", "#FBCFE8",
];

export function Swatches({ value, onPick }: { value?: string | null; onPick: (color: string) => void }) {
  return (
    <div className="grid grid-cols-8 gap-1">
      {DOCUMENT_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          aria-label={color}
          title={color}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(color)}
          ref={(el) => void (el && (el.style.background = color))}
          className={`size-6 border ${value?.toUpperCase() === color ? "border-border-signal outline-1 outline-border-signal" : "border-border-default hover:border-border-strong"}`}
        />
      ))}
    </div>
  );
}

/** Text colour, highlight and fill. `none` is the label of the choice without a colour. */
export function ColorMenu({
  label,
  icon,
  value,
  none,
  colors,
  disabled,
  onPick,
}: {
  label: string;
  icon: LucideIcon;
  value: string | null;
  none?: string;
  /** Instead of the normal ones, when the file format has a fixed list. */
  colors?: { name: string; color: string }[];
  disabled?: boolean;
  onPick: (color: string | null) => void;
}) {
  return (
    <Popover label={label} icon={icon} disabled={disabled} mark={value}>
      {(close) => {
        const pick = (color: string | null) => {
          close();
          onPick(color);
        };
        return (
          <div className="flex w-60 flex-col gap-2.5 p-3">
            {colors ? (
              <div className="grid grid-cols-8 gap-1">
                {colors.map(({ name, color }) => (
                  <button
                    key={name}
                    type="button"
                    aria-label={name}
                    title={name}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(name)}
                    ref={(el) => void (el && (el.style.background = color))}
                    className="size-6 border border-border-default hover:border-border-strong"
                  />
                ))}
              </div>
            ) : (
              <Swatches value={value} onPick={pick} />
            )}
            {none && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(null)}
                className="t-body-sm h-8 border border-border-default text-text-secondary hover:bg-bg-hover"
              >
                {none}
              </button>
            )}
          </div>
        );
      }}
    </Popover>
  );
}
