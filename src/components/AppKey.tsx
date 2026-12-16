/** The M of the MECH logo (Figma 10:89). The Japanese part is left out: it cannot be read this small. */
const M = "M75.7029 0H102.343V72H77.5543V29.7257L51.4286 61.92H50.1943L24.1714 29.7257V72H0V0H27.36L51.4286 31.3714L75.7029 0Z";

/** The app icon: white M on signal orange. 22 px in the title bar. */
export function AppKey({ className = "size-5.5" }: { className?: string }) {
  return (
    <span className={`flex shrink-0 items-center justify-center bg-bg-signal text-text-on-signal ${className}`} aria-hidden>
      <svg viewBox="0 0 102.343 72" className="w-3/5" fill="currentColor">
        <path d={M} />
      </svg>
    </span>
  );
}
