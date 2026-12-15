import { ChevronDown } from "lucide-react";
import { Icon } from "./Icon";

type SelectProps<T extends string | number> = {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  className?: string;
};

/** Bordered value that opens the system's list (Figma 129:1138, 136:3291). */
export function Select<T extends string | number>({ label, value, options, onChange, className = "" }: SelectProps<T>) {
  const shown = options.find((o) => o.value === value)?.label ?? String(value);
  return (
    <span
      className={`relative flex items-center gap-1.5 border border-border-default bg-bg-base px-2 py-1 focus-within:border-border-signal hover:bg-bg-hover ${className}`}
    >
      <span className="t-mono-sm min-w-0 flex-1 truncate text-text-primary">{shown}</span>
      <Icon icon={ChevronDown} size={12} className="shrink-0 text-icon-default" />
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
  );
}

/** Label with a select beside it (Figma 129:1138, ADVANCED). */
export function SelectRow<T extends string | number>(props: Omit<SelectProps<T>, "className">) {
  return (
    <label className="flex items-center gap-2">
      <span className="t-label-lg flex-1 text-text-secondary">{props.label}</span>
      <Select {...props} />
    </label>
  );
}
