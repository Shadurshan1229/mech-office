import { changeLabel } from "../lib/compress";

/** "-73%" chip, green when something is saved. */
export function ChangeBadge({ before, after }: { before: number; after: number }) {
  const label = changeLabel(before, after);
  return (
    <span
      className={`t-mono-caps shrink-0 px-2 py-0.75 ${
        label === "0%" ? "bg-bg-hover text-text-secondary" : "bg-bg-success-subtle text-text-success"
      }`}
    >
      {label}
    </span>
  );
}
