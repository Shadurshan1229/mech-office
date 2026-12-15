import type { Rotation } from "../../../lib/pagePlan";

/** PDF / Page thumb (Figma 126:643): every page is fitted into a 96 x 124 area. */
export const BOX_W = 96;
export const BOX_H = 124;

/** Page image on white paper. `rotation` turns the picture without rendering it again. `zoom` makes the area smaller. */
export function PaperThumb({
  src,
  size,
  rotation = 0,
  zoom = 1,
}: {
  src: string | undefined;
  size: [number, number];
  rotation?: Rotation;
  zoom?: number;
}) {
  const [w, h] = size;
  const sideways = rotation % 180 !== 0;
  const [boxW, boxH] = [BOX_W * zoom, BOX_H * zoom];
  const fit = sideways ? Math.min(boxW / h, boxH / w) : Math.min(boxW / w, boxH / h);
  const width = Math.max(1, Math.round(w * fit));
  const height = Math.max(1, Math.round(h * fit));
  return (
    <span className="flex items-center justify-center" style={{ height: boxH, width: boxW }}>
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
