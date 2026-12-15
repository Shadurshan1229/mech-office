import { memo, useEffect, useRef, useState } from "react";
import { DndContext, DragOverlay, PointerSensor, useDraggable, useSensor, useSensors, type Announcements } from "@dnd-kit/core";
import { Copy, FileDown, Plus, RotateCw, Trash2 } from "lucide-react";
import { Icon } from "../../../../components/Icon";
import { formatBytes, pagesLabel } from "../../../../lib/format";
import {
  deletePages,
  duplicatePages,
  flatten,
  movePages,
  nudgePages,
  rotatePages,
  type DropTarget,
  type PlanPage,
  type Section,
} from "../../../../lib/pagePlan";
import { pickAndAppend } from "../../../../shell/openFiles";
import { IS_MAC } from "../../../../shell/platform";
import { useBoards, type Board } from "../../../../store/boards";
import { useDocuments } from "../../../../store/documents";
import { useJob } from "../../../../store/job";
import { extractSelected } from "../../../../store/saveActions";
import { PaperThumb } from "../../workspace/PaperThumb";
import { FileTag } from "./FileTag";

/** Pages are dragged by mouse only; Alt + arrow moves them by keyboard. */
const SILENT: Announcements = {
  onDragStart: () => undefined,
  onDragOver: () => undefined,
  onDragEnd: () => undefined,
  onDragCancel: () => undefined,
};
const A4: [number, number] = [595, 842];

/** "A·01": the file's tag and the page number in that file. */
const pageLabel = (tag: string, page: PlanPage) => `${tag}·${String(page.sourceIndex + 1).padStart(2, "0")}`;

const BoardPage = memo(function BoardPage({
  owner,
  page,
  label,
  selected,
  dragged,
}: {
  owner: string;
  page: PlanPage;
  label: string;
  selected: boolean;
  dragged: boolean;
}) {
  const src = useDocuments((s) => s.thumbs[page.sourceDocId]?.[page.sourceIndex]);
  const size = useDocuments((s) => s.docs.find((d) => d.docId === page.sourceDocId)?.pageSizes[page.sourceIndex]) ?? A4;
  const { setNodeRef, listeners } = useDraggable({ id: page.key });
  return (
    <button
      ref={setNodeRef}
      type="button"
      data-page-key={page.key}
      aria-pressed={selected}
      aria-label={`Page ${label}`}
      {...listeners}
      onClick={(e) => {
        const how = e.shiftKey ? "range" : (IS_MAC ? e.metaKey : e.ctrlKey) ? "toggle" : "only";
        useBoards.getState().select(owner, page.key, how);
      }}
      className={`flex flex-col items-center gap-1.5 border p-1.5 transition-colors duration-150 ${
        selected ? "border-border-signal bg-bg-signal-subtle" : "border-transparent hover:bg-bg-hover"
      } ${dragged ? "opacity-40" : ""}`}
    >
      <PaperThumb src={src} size={size} rotation={page.rotation} />
      <span className={`t-mono-caps ${selected ? "text-text-signal" : "text-text-secondary"}`}>{label}</span>
    </button>
  );
});

/** Finds where a drop at this point would land, from the thumbnails on screen. */
function targetAt(board: HTMLElement, x: number, y: number): DropTarget | null {
  let section: { el: HTMLElement; distance: number } | null = null;
  for (const el of board.querySelectorAll<HTMLElement>("[data-section]")) {
    const box = el.getBoundingClientRect();
    const distance = Math.max(box.top - y, y - box.bottom, 0);
    if (!section || distance < section.distance) section = { el, distance };
  }
  if (!section) return null;
  let best = { index: 0, rowDistance: Infinity, distance: Infinity };
  section.el.querySelectorAll<HTMLElement>("[data-page-key]").forEach((el, index) => {
    const box = el.getBoundingClientRect();
    const rowDistance = Math.max(box.top - y, y - box.bottom, 0);
    const middle = (box.left + box.right) / 2;
    const distance = Math.abs(x - middle);
    if (rowDistance < best.rowDistance || (rowDistance === best.rowDistance && distance < best.distance)) {
      best = { index: x > middle ? index + 1 : index, rowDistance, distance };
    }
  });
  return { docId: section.el.dataset.section!, index: best.index };
}

/** Line that shows where dragged pages will land. */
const DropLine = () => <span aria-hidden className="pointer-events-none absolute inset-y-0 -left-1.5 z-10 w-0.5 bg-bg-signal" />;

function FileSection({
  owner,
  section,
  tags,
  board,
  dragging,
  dropIndex,
}: {
  owner: string;
  section: Section;
  tags: Map<string, string>;
  board: Board;
  dragging: boolean;
  dropIndex: number | null;
}) {
  const doc = useDocuments((s) => s.docs.find((d) => d.docId === section.docId));
  const { pages } = section;
  return (
    <section data-section={section.docId} className="flex flex-col gap-2.5">
      <header className="flex items-center gap-2.5">
        <FileTag tag={section.tag} />
        <h3 className="t-label-lg m-0 truncate text-text-primary">{doc?.name}</h3>
        <span className="t-mono-caps shrink-0 text-text-secondary">
          {pagesLabel(pages.length)} · {formatBytes(doc?.sizeBytes ?? 0)}
        </span>
      </header>
      <div className="flex min-h-8 flex-wrap gap-2.5">
        {pages.map((page, i) => (
          <div key={page.key} className="relative">
            {dropIndex === i && <DropLine />}
            <BoardPage
              owner={owner}
              page={page}
              label={pageLabel(tags.get(page.sourceDocId) ?? "?", page)}
              selected={board.selected.has(page.key)}
              dragged={dragging && board.selected.has(page.key)}
            />
          </div>
        ))}
        {dropIndex !== null && dropIndex >= pages.length && (
          <div className="relative w-0 self-stretch">
            <DropLine />
          </div>
        )}
        {pages.length === 0 && dropIndex === null && (
          <p className="t-body-sm self-center text-text-secondary">No pages left from this file. Drag some here, or undo.</p>
        )}
      </div>
    </section>
  );
}

function SelectionBar({ owner, count }: { owner: string; count: number }) {
  const { edit } = useBoards.getState();
  const busy = useJob((s) => s.job?.status === "running");
  const selected = () => useBoards.getState().boards[owner]!.selected;
  const actions = [
    { label: "Rotate", icon: RotateCw, run: () => edit(owner, (p) => rotatePages(p, selected())) },
    { label: "Duplicate", icon: Copy, run: () => edit(owner, (p) => duplicatePages(p, selected())) },
    { label: "Extract", icon: FileDown, run: () => void extractSelected(owner), disabled: busy },
    { label: "Delete", icon: Trash2, run: () => edit(owner, (p) => deletePages(p, selected())) },
  ];
  return (
    <div
      role="toolbar"
      aria-label="Selected pages"
      className="absolute bottom-6 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 bg-bg-inverse py-1.5 pr-1.5 pl-3.5"
    >
      <span className="t-mono-caps whitespace-nowrap text-text-inverse">{count} SELECTED</span>
      <span aria-hidden className="mx-1 h-4.5 w-px bg-text-inverse opacity-25" />
      {actions.map(({ label, icon, run, disabled }) => (
        <button
          key={label}
          type="button"
          disabled={disabled}
          onClick={run}
          className="t-label-md flex items-center gap-1.5 px-2.5 py-1.5 text-text-inverse transition-colors duration-150 hover:bg-bg-inverse-hover disabled:opacity-50"
        >
          <Icon icon={icon} size={14} />
          {label}
        </button>
      ))}
    </div>
  );
}

/** Delete, Escape, select all, and Alt + arrow to move pages without a mouse. */
function useBoardKeys(owner: string, dragging: boolean) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || dragging) return;
      const { boards, edit, selectAll, clearSelection } = useBoards.getState();
      const selected = boards[owner]?.selected;
      if (!selected) return;
      if ((IS_MAC ? e.metaKey : e.ctrlKey) && e.key.toLowerCase() === "a") selectAll(owner);
      else if (e.key === "Delete" || e.key === "Backspace") edit(owner, (p) => (selected.size ? deletePages(p, selected) : p));
      else if (e.key === "Escape") clearSelection(owner);
      else if (e.altKey && e.key === "ArrowLeft") edit(owner, (p) => nudgePages(p, selected, -1));
      else if (e.altKey && e.key === "ArrowRight") edit(owner, (p) => nudgePages(p, selected, 1));
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [owner, dragging]);
}

/** All pages of the output, grouped by file (Figma 129:1312). */
export function PageBoard({ owner, board }: { owner: string; board: Board }) {
  const { plan, selected } = board;
  const total = flatten(plan).length;
  const tags = new Map(plan.map((s) => [s.docId, s.tag]));
  const scroller = useRef<HTMLDivElement>(null);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  const dropRef = useRef<DropTarget | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  useBoardKeys(owner, dragKey !== null);

  // Follow the pointer while dragging. Scrolling moves the pages under a still pointer too.
  useEffect(() => {
    if (dragKey === null) return;
    const el = scroller.current!;
    let point: { x: number; y: number } | null = null;
    const update = () => {
      if (!point) return;
      const next = targetAt(el, point.x, point.y);
      const current = dropRef.current;
      if (next?.docId === current?.docId && next?.index === current?.index) return;
      dropRef.current = next;
      setDrop(next);
    };
    const onMove = (e: PointerEvent) => {
      point = { x: e.clientX, y: e.clientY };
      update();
    };
    window.addEventListener("pointermove", onMove, true);
    el.addEventListener("scroll", update);
    return () => {
      window.removeEventListener("pointermove", onMove, true);
      el.removeEventListener("scroll", update);
    };
  }, [dragKey]);

  const endDrag = () => {
    setDragKey(null);
    setDrop(null);
    dropRef.current = null;
  };
  const dragged = dragKey === null ? undefined : flatten(plan).find((p) => p.key === dragKey);
  const draggedDoc = useDocuments((s) => s.docs.find((d) => d.docId === dragged?.sourceDocId));
  const draggedThumb = useDocuments((s) => (dragged ? s.thumbs[dragged.sourceDocId]?.[dragged.sourceIndex] : undefined));

  return (
    <section className="relative flex min-w-0 flex-1 flex-col bg-bg-raised" aria-label="Page board">
      <p className="t-mono-caps shrink-0 truncate px-4 py-2.5 text-text-secondary">
        {plan.length} {plan.length === 1 ? "FILE" : "FILES"} · {pagesLabel(total)} · DRAG TO REORDER · SHIFT-CLICK TO SELECT
      </p>
      <DndContext
        sensors={sensors}
        accessibility={{ announcements: SILENT, container: document.body }}
        onDragStart={({ active }) => {
          const key = String(active.id);
          if (!selected.has(key)) useBoards.getState().select(owner, key, "only");
          setDragKey(key);
        }}
        onDragEnd={() => {
          const target = dropRef.current;
          if (target) useBoards.getState().edit(owner, (p) => movePages(p, useBoards.getState().boards[owner]!.selected, target));
          endDrag();
        }}
        onDragCancel={endDrag}
      >
        <div
          ref={scroller}
          onClick={(e) => {
            if (!(e.target as HTMLElement).closest("button")) useBoards.getState().clearSelection(owner);
          }}
          className={`flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 pt-2 ${selected.size ? "pb-20" : "pb-6"}`}
        >
          {plan.map((section) => (
            <FileSection
              key={section.docId}
              owner={owner}
              section={section}
              tags={tags}
              board={board}
              dragging={dragKey !== null}
              dropIndex={drop?.docId === section.docId ? drop.index : null}
            />
          ))}
          <button
            type="button"
            onClick={() => void pickAndAppend(owner)}
            className="flex shrink-0 items-center justify-center gap-2 border border-dashed border-border-strong py-3.5 text-text-secondary transition-colors duration-150 hover:bg-bg-hover"
          >
            <Icon icon={Plus} className="text-icon-default" />
            <span className="t-label-md">Drop more PDFs to append</span>
          </button>
        </div>
        <DragOverlay dropAnimation={null}>
          {dragged && (
            <div className="relative flex w-27.5 flex-col items-center gap-1.5 border border-border-signal bg-bg-signal-subtle p-1.5">
              <PaperThumb src={draggedThumb} size={draggedDoc?.pageSizes[dragged.sourceIndex] ?? A4} rotation={dragged.rotation} />
              <span className="t-mono-caps text-text-signal">
                {selected.size > 1 ? pagesLabel(selected.size) : pageLabel(tags.get(dragged.sourceDocId) ?? "?", dragged)}
              </span>
            </div>
          )}
        </DragOverlay>
      </DndContext>
      {selected.size > 0 && dragKey === null && <SelectionBar owner={owner} count={selected.size} />}
    </section>
  );
}
