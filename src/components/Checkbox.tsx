import { Check } from "lucide-react";
import { Icon } from "./Icon";

export function CheckSquare({ checked }: { checked: boolean }) {
  return (
    <span
      className={`flex size-4 shrink-0 items-center justify-center border ${
        checked ? "border-border-signal bg-bg-signal text-text-on-signal" : "border-border-default bg-bg-raised"
      }`}
    >
      {checked && <Icon icon={Check} size={12} />}
    </span>
  );
}

/** Square checkbox with its label (Figma 129:1312). */
export function Checkbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex items-center gap-2 text-left"
    >
      <CheckSquare checked={checked} />
      <span className="t-label-lg text-text-secondary">{label}</span>
    </button>
  );
}
