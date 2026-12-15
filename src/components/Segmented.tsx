type Option<T extends string> = { value: T; label: string };

/** Segmented control: selected = subtle signal fill + full signal border (never one side). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Option<T>[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1">
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(o.value)}
            className={`t-label-lg h-8 flex-1 border px-2 whitespace-nowrap transition-colors duration-150 ${
              selected
                ? "border-border-signal bg-bg-signal-subtle text-text-primary"
                : "border-border-default text-text-secondary hover:bg-bg-hover"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
