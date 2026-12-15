import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type Announcements } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { GitMerge, GripVertical, Plus, X } from "lucide-react";
import { Button } from "../../../../components/Button";
import { Checkbox } from "../../../../components/Checkbox";
import { Field } from "../../../../components/Field";
import { Icon } from "../../../../components/Icon";
import { pagesLabel } from "../../../../lib/format";
import { flatten, moveFile, removeFile, type Section } from "../../../../lib/pagePlan";
import { pickAndAppend } from "../../../../shell/openFiles";
import { useBoards, type Board, type BoardOptions } from "../../../../store/boards";
import { useDocuments } from "../../../../store/documents";
import type { JobTool } from "../../../../store/job";
import { boardFileName, outputFiles, saveBoard } from "../../../../store/saveActions";
import { useSettings } from "../../../../store/settings";
import { DonePanel } from "../../done/DonePanel";
import { InspectorSection, ToolInspector } from "../Inspector";
import { JobAction, useDoneJob } from "../JobAction";
import { FileTag } from "./FileTag";
import { PageBoard } from "./PageBoard";

const BOARD_JOBS: JobTool[] = ["merge", "organize", "extract-pages"];

function FileRow({ owner, section, board }: { owner: string; section: Section; board: Board }) {
  const name = useDocuments((s) => s.docs.find((d) => d.docId === section.docId)?.name) ?? "";
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: section.docId,
  });
  const selected = section.pages.filter((p) => board.selected.has(p.key)).length;
  return (
    <li
      ref={setNodeRef}
      style={{ transform: transform ? `translateY(${transform.y}px)` : undefined, transition }}
      className={`relative flex items-center gap-2.5 border bg-bg-base py-2.5 pr-2.5 pl-2 ${
        isDragging ? "z-10 border-border-signal" : "border-border-default"
      }`}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Move ${name}`}
        className="flex shrink-0 text-icon-muted hover:text-icon-default"
      >
        <Icon icon={GripVertical} />
      </button>
      <FileTag tag={section.tag} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="t-label-md truncate text-text-primary" title={name}>
          {name}
        </span>
        <span className="t-mono-caps text-text-secondary">
          {pagesLabel(section.pages.length)}
          {selected > 0 && ` · ${selected} SELECTED`}
        </span>
      </div>
      {board.plan.length > 1 && (
        <button
          type="button"
          aria-label={`Take ${name} off the board`}
          onClick={() => useBoards.getState().edit(owner, (p) => removeFile(p, section.docId))}
          className="flex size-5 shrink-0 items-center justify-center text-icon-default hover:bg-bg-hover"
        >
          <Icon icon={X} size={14} />
        </button>
      )}
    </li>
  );
}

function MergeInspector({ owner, board }: { owner: string; board: Board }) {
  const { edit, patchBoard } = useBoards.getState();
  useSettings((s) => s.settings.nameSuffix); // the suggested name depends on it
  const pageCount = flatten(board.plan).length;
  const merging = outputFiles(board).length > 1;
  const name = boardFileName(board);
  const option = (key: keyof BoardOptions) => ({
    checked: board.options[key],
    onChange: (checked: boolean) => patchBoard(owner, { options: { ...board.options, [key]: checked } }),
  });
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 3 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  // Spoken by screen readers while a file is moved.
  const nameOf = (id: string | number) => useDocuments.getState().docs.find((d) => d.docId === id)?.name ?? "file";
  const placeOf = (id: string | number) => `position ${board.plan.findIndex((s) => s.docId === id) + 1} of ${board.plan.length}`;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}.`,
    onDragOver: ({ active, over }) => (over ? `${nameOf(active.id)} is over ${placeOf(over.id)}.` : undefined),
    onDragEnd: ({ active, over }) => `${nameOf(active.id)} dropped${over ? ` at ${placeOf(over.id)}` : ""}.`,
    onDragCancel: ({ active }) => `${nameOf(active.id)} was put back.`,
  };
  return (
    <ToolInspector
      title="Merge & organize"
      hint="ORDER HERE = ORDER IN OUTPUT"
      footer={
        <JobAction
          docId={owner}
          tools={BOARD_JOBS}
          icon={GitMerge}
          label={`${merging ? "Merge" : "Save"} ${pageCount} ${pageCount === 1 ? "page" : "pages"}`}
          target={name}
          disabled={pageCount === 0}
          onRun={() => void saveBoard(owner)}
        />
      }
    >
      <InspectorSection label={`FILES · ${board.plan.length}`}>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          accessibility={{ announcements, container: document.body }}
          onDragEnd={({ active, over }) => {
            if (over) edit(owner, (p) => moveFile(p, String(active.id), p.findIndex((s) => s.docId === over.id)));
          }}
        >
          <SortableContext items={board.plan.map((s) => s.docId)} strategy={verticalListSortingStrategy}>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {board.plan.map((section) => (
                <FileRow key={section.docId} owner={owner} section={section} board={board} />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
        <Button variant="secondary" icon={Plus} onClick={() => void pickAndAppend(owner)} className="w-full">
          Add files
        </Button>
      </InspectorSection>
      <InspectorSection label="OUTPUT">
        <Field label="File name" value={name} commit={(text) => patchBoard(owner, { outName: text.trim() || null })} />
        <Checkbox label="Keep bookmarks and links" {...option("keepBookmarksAndLinks")} />
        {merging && <Checkbox label="Add a bookmark per file" {...option("bookmarkPerFile")} />}
        <Checkbox label="Normalise page size to A4" {...option("normalizeA4")} />
      </InspectorSection>
    </ToolInspector>
  );
}

/** Merge & organize (Figma 129:1312): the board and its inspector. */
export function MergeTool({ docId }: { docId: string }) {
  const board = useBoards((s) => s.boards[docId]);
  const done = useDoneJob(docId, BOARD_JOBS);
  if (!board) return null;
  return (
    <>
      <PageBoard owner={docId} board={board} />
      {done ? <DonePanel job={done} /> : <MergeInspector owner={docId} board={board} />}
    </>
  );
}
