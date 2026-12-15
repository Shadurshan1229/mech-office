import { useState, type PointerEvent } from "react";
import { strokePath, type Stroke } from "../../../../lib/ink";

/** Closer points than this only add jitter. */
const MIN_STEP = 1.5;

/** The paper to sign on (Figma 135:2577). White in both themes, like a page. */
export function DrawPad({
  strokes,
  color,
  width,
  onStroke,
}: {
  strokes: Stroke[];
  color: string;
  width: number;
  onStroke: (stroke: Stroke) => void;
}) {
  const [current, setCurrent] = useState<Stroke | null>(null);

  const add = (e: PointerEvent<SVGSVGElement>, stroke: Stroke): Stroke => {
    const { left, top } = e.currentTarget.getBoundingClientRect();
    const next = [...stroke];
    // Fast strokes have more points than there are events. Without them, curves get corners.
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const { clientX, clientY } of events.length > 0 ? events : [e.nativeEvent]) {
      const point = { x: clientX - left, y: clientY - top };
      const last = next[next.length - 1];
      if (!last || Math.hypot(point.x - last.x, point.y - last.y) >= MIN_STEP) next.push(point);
    }
    return next;
  };

  const finish = () => {
    if (current) onStroke(current);
    setCurrent(null);
  };

  return (
    <div className="relative h-52.5 overflow-hidden border border-border-default bg-paper">
      <span aria-hidden className="t-label-lg absolute top-36 left-6 text-text-muted">
        ×
      </span>
      <svg aria-hidden className="absolute top-40 left-10 h-px w-120 stroke-border-strong" strokeDasharray="4 4">
        <line x1="0" y1="0.5" x2="480" y2="0.5" />
      </svg>
      <span aria-hidden className="t-mono-caps absolute top-43 left-10 text-text-muted">
        SIGN ABOVE THE LINE
      </span>
      <svg
        role="img"
        aria-label="Drawing pad"
        data-pad
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setCurrent(add(e, []));
        }}
        onPointerMove={(e) => {
          if (current) setCurrent(add(e, current));
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        className="absolute inset-0 size-full cursor-crosshair touch-none"
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {strokes.map((stroke, i) => (
          <path key={i} d={strokePath(stroke)} />
        ))}
        {current && <path d={strokePath(current)} />}
      </svg>
    </div>
  );
}
