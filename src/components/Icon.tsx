import type { LucideIcon, LucideProps } from "lucide-react";

type IconProps = Omit<LucideProps, "ref"> & {
  icon: LucideIcon;
  /** 16 dense (default), 18 tool rail, 20 default, 24 primary, 32 feature. */
  size?: number;
};

/** Lucide glyph at 1.5 stroke at every size, square caps (DESIGN_TOKENS.md). */
export function Icon({ icon: Glyph, size = 16, className, ...rest }: IconProps) {
  return (
    <Glyph
      size={size}
      strokeWidth={1.5}
      absoluteStrokeWidth
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden
      className={className}
      {...rest}
    />
  );
}
