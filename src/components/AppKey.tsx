import { Type } from "lucide-react";

/**
 * MECH OS "Key" app icon at title-bar size (22 px): raised surface, ink glyph,
 * 3-letter mono code bottom-left. Figma: App Icon (72:5104).
 */
export function AppKey({ code = "PDF" }: { code?: string }) {
  return (
    <span
      className="relative flex size-5.5 shrink-0 items-center justify-center overflow-hidden border-[0.5px] border-border-strong bg-bg-raised pb-0.5 text-text-primary"
      aria-hidden
    >
      <Type size={10} strokeWidth={1.5} absoluteStrokeWidth strokeLinecap="square" strokeLinejoin="miter" />
      <span className="absolute bottom-0 left-0.5 font-data text-[3px] leading-[1.3] tracking-[0.12em] text-text-secondary uppercase">
        {code}
      </span>
    </span>
  );
}
