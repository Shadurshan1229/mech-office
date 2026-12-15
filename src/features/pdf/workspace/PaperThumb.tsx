import type { Rotation } from "../../../lib/pagePlan";

/** PDF / Page thumb (Figma 126:643): every page is fitted into a 96 x 124 area. */
export const BOX_W = 96;
export const BOX_H = 124;

/** Page image on white paper. `rotation` turns the picture without rendering it again. */
export function PaperThumb({ src, size, rotation = 0 }: { src: string | undefined; size: [number, number]; rotation?: Rotation }) {
  const [w, h] = size;
  const sideways = rotation % 180 !== 0;
  const fit = sideways ? Math.min(BOX_W / h, BOX_H / w) : Math.min(BOX_W / w, BOX_H / h);
  const width = Math.max(1, Math.round(w * fit));
  const height = Math.max(1, Math.round(h * fit));
  return (
    <span className="flex items-center justify-center" style={{ height: BOX_H, width: BOX_W }}>
      <span
        className="relative block border border-border-default bg-paper"
        style={sideways ? { width: height, height: width } : { width, height }}
      >
        {src && (
          <img
            src={src}
            alt=""
            draggable={false}
            className="absolute top-1/2 left-1/2 block max-w-none"
            style={{
              width: sideways ? width - 2 : "100%",
              height: sideways ? height - 2 : "100%",
              transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
            }}
          />
        )}
      </span>
    </span>
  );
}
