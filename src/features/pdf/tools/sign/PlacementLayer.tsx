import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { X } from "lucide-react";
import { Icon } from "../../../../components/Icon";
import {
  centredOn,
  dateSpot,
  keepDate,
  move,
  onPage,
  resize,
  startSize,
  type Box,
  type Corner,
  type Placement,
  type Point,
  type Size,
} from "../../../../lib/sign";
import { useJob } from "../../../../store/job";
import { useSign } from "../../../../store/sign";
import { ratioOf, useSignatures } from "../../../../store/signatures";

const CORNERS: { corner: Corner; at: string; cursor: string }[] = [
  { corner: "nw", at: "-top-1.25 -left-1.25", cursor: "cursor-nwse-resize" },
  { corner: "ne", at: "-top-1.25 -right-1.25", cursor: "cursor-nesw-resize" },
  { corner: "sw", at: "-bottom-1.25 -left-1.25", cursor: "cursor-nesw-resize" },
  { corner: "se", at: "-right-1.25 -bottom-1.25", cursor: "cursor-nwse-resize" },
];
/** Room the size label needs above the signature, in pixels. */
const CHIP_H = 30;
const NONE: Placement[] = [];
const NO_DATE: Size = [0, 0];

type Grab = "move" | "date" | Corner;
type Drag = { id: string; grab: Grab; from: Point; start: Placement };

/** What is on the pages is about to change, so the last result no longer matches it. */
const dropResult = () => useJob.getState().dismiss();

/** Signatures on one page: click to place, drag to move, corners to resize (Figma 128:1028). */
export function PlacementLayer({
  docId,
  page,
  sizes,
  px,
}: {
  docId: string;
  page: number;
  sizes: Size[];
  /** CSS pixels per point. */
  px: number;
}) {
  const size = sizes[page]!;
  const placements = useSign((s) => s.placements[docId]) ?? NONE;
  const activeId = useSign((s) => s.activeId);
  const { addDate, lockRatio, everyPage } = useSign((s) => s.options);
  const date = useSign((s) => s.date);
  const { place, change, remove, activate, setCreating } = useSign.getState();
  const signatures = useSignatures((s) => s.list);
  const selectedId = useSignatures((s) => s.selectedId);
  const selected = signatures.find((s) => s.id === selectedId);

  const layer = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hover, setHover] = useState<Point | null>(null);

  const dateSize = date?.size ?? NO_DATE;
  const own = new Set(placements.filter((p) => p.page === page).map((p) => p.id));
  const shown = placements
    .filter((p) => everyPage || own.has(p.id))
    .map((p) => onPage(p, page, sizes[p.page]!, size, dateSize));

  const pointOf = (e: PointerEvent): Point => {
    const { left, top } = layer.current!.getBoundingClientRect();
    return { x: (e.clientX - left) / px, y: (e.clientY - top) / px };
  };

  const onPointerDown = (e: PointerEvent) => {
    const target = e.target as HTMLElement;
    if (e.button !== 0 || target.closest("[data-chip]")) return;
    const at = pointOf(e);
    const grabbed = target.closest<HTMLElement>("[data-grab]");
    const found = shown.find((p) => p.id === grabbed?.dataset.placement);
    let start: Placement;
    if (found) {
      dropResult();
      // Picked up on another page: that page becomes its own.
      start = found;
      change(docId, found.id, () => found);
      activate(found.id);
    } else {
      if (!selected) return setCreating({ mode: "draw" });
      dropResult();
      const box = centredOn(at, startSize(ratioOf(selected), size), size);
      start = { id: crypto.randomUUID(), signatureId: selected.id, page, box, date: dateSpot(box, dateSize, size) };
      place(docId, start);
    }
    layer.current!.setPointerCapture(e.pointerId);
    drag.current = { id: start.id, grab: found ? (grabbed!.dataset.grab as Grab) : "move", from: at, start };
    setDragging(true);
    setHover(null);
    // For the arrow and Delete keys, once it is on the page.
    requestAnimationFrame(() =>
      layer.current?.querySelector<HTMLElement>(`[role=group][data-placement="${start.id}"]`)?.focus({ preventScroll: true }),
    );
  };

  const onPointerMove = (e: PointerEvent) => {
    const at = pointOf(e);
    const d = drag.current;
    if (!d) {
      setHover((e.target as HTMLElement).closest("[data-grab],[data-chip]") ? null : at);
      return;
    }
    const { start, grab } = d;
    const [dx, dy] = [at.x - d.from.x, at.y - d.from.y];
    change(docId, d.id, () => {
      if (grab === "move") return move(start, dx, dy, size, dateSize);
      if (grab === "date") return { ...start, date: keepDate({ x: start.date.x + dx, y: start.date.y + dy }, dateSize, size) };
      const { box } = start;
      const corner = {
        x: (grab === "nw" || grab === "sw" ? box.x : box.x + box.w) + dx,
        y: (grab === "nw" || grab === "ne" ? box.y : box.y + box.h) + dy,
      };
      return { ...start, box: resize(box, grab, corner, size, lockRatio ? box.w / box.h : null) };
    });
  };

  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };

  const ghost = !dragging && hover && selected ? centredOn(hover, startSize(ratioOf(selected), size), size) : null;
  const style = (b: Box) => ({ left: b.x * px, top: b.y * px, width: b.w * px, height: b.h * px });

  return (
    <div
      ref={layer}
      onPointerDown={onPointerDown}
      // The browser would move the focus from the signature to the canvas.
      onMouseDown={(e) => e.preventDefault()}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerLeave={() => setHover(null)}
      className="absolute inset-0 cursor-crosshair touch-none"
    >
      {ghost && selected && (
        <img src={selected.url} alt="" draggable={false} className="pointer-events-none absolute opacity-40" style={style(ghost)} />
      )}
      {shown.map((p) => {
        const signature = signatures.find((s) => s.id === p.signatureId);
        return (
          signature && (
            <PlacedSignature
              key={p.id}
              placement={p}
              name={signature.name}
              url={signature.url}
              style={style(p.box)}
              // On every page, only the one it was put on shows the handles and takes the keyboard.
              active={p.id === activeId && own.has(p.id)}
              focusable={own.has(p.id)}
              chipBelow={p.box.y * px < CHIP_H}
              onRemove={() => {
                dropResult();
                remove(docId, p.id);
              }}
              onNudge={(dx, dy) => {
                dropResult();
                change(docId, p.id, () => move(p, dx, dy, size, dateSize));
              }}
              onFocus={() => activate(p.id)}
              onRelease={() => activate(null)}
            />
          )
        );
      })}
      {addDate &&
        date &&
        shown.map((p) => (
          <img
            key={p.id}
            src={date.url}
            alt="Date"
            title="Drag to move the date"
            draggable={false}
            data-grab="date"
            data-placement={p.id}
            className="absolute cursor-move outline-1 outline-dashed outline-transparent hover:outline-border-signal"
            style={style({ ...p.date, w: dateSize[0], h: dateSize[1] })}
          />
        ))}
    </div>
  );
}

function PlacedSignature({
  placement,
  name,
  url,
  style,
  active,
  focusable,
  chipBelow,
  onRemove,
  onNudge,
  onFocus,
  onRelease,
}: {
  placement: Placement;
  name: string;
  url: string;
  style: { left: number; top: number; width: number; height: number };
  active: boolean;
  focusable: boolean;
  chipBelow: boolean;
  onRemove: () => void;
  onNudge: (dx: number, dy: number) => void;
  onFocus: () => void;
  onRelease: () => void;
}) {
  const { id, box } = placement;

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return; // the Remove button has its own keys
    const step = e.shiftKey ? 10 : 1;
    const arrows: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const arrow = arrows[e.key];
    if (arrow) onNudge(...arrow);
    else if (e.key === "Delete" || e.key === "Backspace") onRemove();
    else if (e.key === "Escape") onRelease();
    else return;
    e.preventDefault();
  };

  return (
    <div
      role="group"
      tabIndex={focusable ? 0 : undefined}
      aria-label={`${name}. Arrow keys move it, Delete removes it.`}
      data-grab="move"
      data-placement={id}
      onKeyDown={onKeyDown}
      onFocus={(e) => e.target === e.currentTarget && onFocus()}
      className="group absolute cursor-move focus-visible:outline-none"
      style={style}
    >
      <img src={url} alt="" draggable={false} className="absolute inset-0 size-full" />
      {/* A frame of its own, so the picture keeps its exact size. */}
      <span
        aria-hidden
        className={`absolute -inset-px border ${
          active ? "border-dashed border-border-signal" : "border-transparent group-hover:border-border-signal"
        }`}
      />
      {active && (
        <>
          {CORNERS.map(({ corner, at, cursor }) => (
            <span
              key={corner}
              data-grab={corner}
              data-placement={id}
              className={`absolute size-2 border border-border-signal bg-paper before:absolute before:-inset-1.5 ${at} ${cursor}`}
            />
          ))}
          <span
            data-chip
            className={`absolute -left-px flex cursor-default items-center gap-2 bg-bg-inverse py-1 pr-1.5 pl-2 text-text-inverse ${
              chipBelow ? "top-full mt-2" : "bottom-full mb-2"
            }`}
          >
            <span className="t-mono-caps whitespace-nowrap">
              {Math.round(box.w)} × {Math.round(box.h)} PT
            </span>
            <button
              type="button"
              aria-label="Remove this signature"
              title="Remove"
              onClick={onRemove}
              className="flex size-4 items-center justify-center hover:bg-bg-inverse-hover"
            >
              <Icon icon={X} size={12} />
            </button>
          </span>
        </>
      )}
    </div>
  );
}
