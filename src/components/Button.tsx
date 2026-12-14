import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Icon } from "./Icon";

type Variant = "primary" | "signal" | "secondary" | "ghost";

const VARIANT: Record<Variant, string> = {
  primary: "bg-bg-inverse text-text-inverse hover:bg-bg-inverse-hover",
  signal: "bg-bg-signal text-text-on-signal hover:bg-bg-signal-hover",
  secondary: "bg-transparent text-text-primary border border-border-strong hover:bg-bg-hover",
  ghost: "bg-transparent text-text-secondary hover:bg-bg-hover",
};

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  icon?: LucideIcon;
  children?: ReactNode;
};

/** MECH button: 40 px tall, sharp corners, sentence-case label. One Signal button per screen. */
export function Button({ variant = "primary", icon, children, className = "", ...rest }: ButtonProps) {
  const pad = variant === "ghost" ? "px-3" : "px-4";
  return (
    <button
      type="button"
      className={`t-label-lg inline-flex h-10 shrink-0 items-center justify-center gap-2 ${pad} transition-colors duration-150 disabled:opacity-50 ${VARIANT[variant]} ${className}`}
      {...rest}
    >
      {icon && <Icon icon={icon} />}
      {children}
    </button>
  );
}
