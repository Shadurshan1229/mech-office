import { memo, useEffect, useState } from "react";
import { renderPage } from "../../../lib/engine";

/** Short wait before asking for a page, so fast scrolling skips pages that only fly past. */
const SETTLE_MS = 60;

type Props = {
  docId: string;
  index: number;
  top: number;
  width: number;
  height: number;
  /** Device pixels per PDF point. */
  scale: number;
  /** Shown stretched until the sharp render arrives. */
  thumb: string | undefined;
};

/** One page on the canvas. Paper stays white in dark mode (ADR-010). */
export const PageView = memo(function PageView({ docId, index, top, width, height, scale, thumb }: Props) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    const timer = window.setTimeout(async () => {
      try {
        const url = await renderPage(docId, index, scale);
        // Decode first, so the old image is swapped out without a blank frame.
        const image = new Image();
        image.src = url;
        await image.decode();
        if (!current) return;
        setSrc(url);
        setFailed(false);
      } catch {
        if (current) setFailed(true);
      }
    }, SETTLE_MS);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [docId, index, scale]);

  const shown = src ?? thumb;
  return (
    <div
      data-page={index + 1}
      className="absolute left-1/2 -translate-x-1/2 bg-paper outline outline-border-default"
      style={{ top, width, height }}
    >
      {shown && <img src={shown} alt={`Page ${index + 1}`} draggable={false} className="block size-full" />}
      {failed && !src && (
        <p className="t-body-sm absolute inset-x-0 top-4 text-center text-text-error">
          Page {index + 1} could not be displayed.
        </p>
      )}
    </div>
  );
});
