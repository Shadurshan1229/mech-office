import { ChevronDown } from "lucide-react";
import { Icon } from "./Icon";

/** Label with a bordered value that opens the system's list (Figma 129:1138, ADVANCED). */
export function SelectRow<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const shown = options.find((o) => o.value === value)?.label ?? String(value);
  return (
    <label className="flex items-center gap-2">
      <span className="t-label-lg flex-1 text-text-secondary">{label}</span>
      <span className="relative flex items-center gap-1.5 border border-border-default bg-bg-base px-2 py-1 focus-within:border-border-signal hover:bg-bg-hover">
        <span className="t-mono-sm text-text-primary">{shown}</span>
        <Icon icon={ChevronDown} size={12} className="text-icon-default" />
        <select
          aria-label={label}
          value={String(value)}
          onChange={(e) => {
            const picked = options.find((o) => String(o.value) === e.target.value);
            if (picked) onChange(picked.value);
          }}
          // The open list takes its text size from here.
          className="t-mono-sm absolute inset-0 size-full cursor-default opacity-0"
        >
          {options.map((o) => (
            <option key={o.value} value={String(o.value)}>
              {o.label}
            </option>
          ))}
        </select>
      </span>
    </label>
  );
}
