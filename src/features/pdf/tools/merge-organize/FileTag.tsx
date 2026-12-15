/** Letter that ties a file to its pages (Figma 129:1312). A is solid, B is Signal, C is plain, then they repeat. */
const TONES = [
  "border-transparent bg-bg-inverse text-text-inverse",
  "border-border-signal bg-bg-signal-subtle text-text-signal",
  "border-border-strong bg-bg-base text-text-primary",
];

export function FileTag({ tag }: { tag: string }) {
  const tone = TONES[(tag.charCodeAt(tag.length - 1) - 65) % TONES.length];
  return (
    <span className={`t-mono-caps flex h-5 min-w-5 shrink-0 items-center justify-center border px-0.5 ${tone}`}>{tag}</span>
  );
}
