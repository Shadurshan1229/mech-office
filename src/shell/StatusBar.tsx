/** Office / Status bar (Figma 126:605): path, document meta, engine + zoom. Mono caps throughout. */
export function StatusBar({ path, meta, right }: { path: string; meta?: string; right?: string }) {
  return (
    <footer className="t-mono-caps flex shrink-0 items-center gap-4 overflow-hidden bg-bg-base px-3.5 py-1.25 whitespace-pre text-text-secondary">
      <span className="truncate">{path}</span>
      {meta && <span>{meta}</span>}
      <span className="flex-1" />
      {right && <span>{right}</span>}
    </footer>
  );
}
