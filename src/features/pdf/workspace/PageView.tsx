import { memo, useEffect, useState, type ReactNode } from "react";

/** Short wait before asking for a page, so fast scrolling skips pages that only fly past. */
const SETTLE_MS = 60;
/** A second version that takes longer than this says so on the page. */
const SLOW_MS = 400;

/** Draws a page and resolves to its image URL. `scale` is device pixels per PDF point. */
export type RenderPage = (index: number, scale: number) => Promise<string>;

/** The latest sharp image. The old one stays until the new one is ready. */
function usePageImage(render: RenderPage | null, index: number, scale: number) {
  const [src, setSrc] = useState<string | null>(null);
  const [state, setState] = useState<"waiting" | "slow" | "ready" | "failed">("waiting");

  useEffect(() => {
    if (!render) return;
    let current = true;
    setState("waiting");
    const timer = window.setTimeout(async () => {
      try {
        const url = await render(index, scale);
        // Decode first, so the old image is swapped out without a blank frame.
        const image = new Image();
        image.src = url;
        await image.decode();
        if (!current) return;
        setSrc(url);
        setState("ready");
      } catch {
        if (current) setState("failed");
      }
    }, SETTLE_MS);
    const slow = window.setTimeout(() => setState((s) => (s === "waiting" ? "slow" : s)), SLOW_MS);
    return () => {
      current = false;
      window.clearTimeout(timer);
      window.clearTimeout(slow);
    };
  }, [render, index, scale]);

  return { src: render ? src : null, state };
}

type Props = {
  render: RenderPage;
  /** Another version of the same page, laid over this one while `showOver` is set. */
  over: RenderPage | null;
  showOver: boolean;
  index: number;
  top: number;
  width: number;
  height: number;
  /** Device pixels per PDF point. */
  scale: number;
  /** Shown stretched until the sharp render arrives. */
  thumb: string | undefined;
  overlay: ((page: number, px: number) => ReactNode) | undefined;
  /** CSS pixels per PDF point. */
  px: number;
};

const NOTES: Partial<Record<string, string>> = { slow: "PREPARING PREVIEW", failed: "NO PREVIEW" };

/** One page on the canvas. Paper stays white in dark mode (ADR-010). */
export const PageView = memo(function PageView({
  render,
  over,
  showOver,
  index,
  top,
  width,
  height,
  scale,
  thumb,
  overlay,
  px,
}: Props) {
  const page = usePageImage(render, index, scale);
  const second = usePageImage(over, index, scale);
  const shown = page.src ?? thumb;
  const note = over && showOver ? NOTES[second.state] : undefined;
  return (
    <div
      data-page={index + 1}
      className="absolute left-1/2 -translate-x-1/2 bg-paper outline outline-border-default"
      style={{ top, width, height }}
    >
      {shown && <img src={shown} alt={`Page ${index + 1}`} draggable={false} className="block size-full" />}
      {second.src && (
        // Stays mounted, so switching between the two is instant.
        <img
          src={second.src}
          alt=""
          draggable={false}
          className={`absolute inset-0 size-full ${showOver ? "" : "invisible"}`}
        />
      )}
      {overlay?.(index, px)}
      {note && (
        <span className="t-mono-caps absolute top-2 right-2 bg-bg-inverse px-2 py-1 text-text-inverse">{note}</span>
      )}
      {page.state === "failed" && !page.src && (
        <p className="t-body-sm absolute inset-x-0 top-4 text-center text-text-error">
          Page {index + 1} could not be displayed.
        </p>
      )}
    </div>
  );
});
