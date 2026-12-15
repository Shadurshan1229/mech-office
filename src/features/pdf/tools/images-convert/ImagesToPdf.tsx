import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type Announcements } from "@dnd-kit/core";
import { rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { FileImage, ImagePlus, RotateCw, X, type LucideIcon } from "lucide-react";
import { Button } from "../../../../components/Button";
import { Field } from "../../../../components/Field";
import { Icon } from "../../../../components/Icon";
import { Segmented } from "../../../../components/Segmented";
import { SelectRow } from "../../../../components/Select";
import { pageLayout, turned, type PageSetup } from "../../../../lib/images";
import { startImages } from "../../../../shell/openFiles";
import { IMAGES_ID, useImageBoard, type BoardImage } from "../../../../store/imageBoard";
import { imagesPdfName, saveImagesPdf } from "../../../../store/saveActions";
import { DonePanel } from "../../done/DonePanel";
import { InspectorSection, ToolInspector } from "../Inspector";
import { JobAction, useDoneJob } from "../JobAction";

const ORIENTATIONS: { value: PageSetup["orientation"]; label: string }[] = [
  { value: "auto", label: "Automatic" },
  { value: "portrait", label: "Portrait" },
  { value: "landscape", label: "Landscape" },
];
const MARGINS = [0, 5, 10, 20];
/** Space for the page in a card, in pixels. */
const AREA = { width: 160, height: 184 };

/** The page as it will be in the PDF: its shape, the margins, and the turned image. */
function PagePreview({ image, setup }: { image: BoardImage; setup: PageSetup }) {
  if (!image.file) return <span className="t-mono-caps text-text-secondary">READING</span>;
  const { widthPx, heightPx, url } = image.file;
  const sideways = turned(image.rotation);
  const page = sideways ? pageLayout(heightPx, widthPx, setup) : pageLayout(widthPx, heightPx, setup);
  const scale = Math.min(AREA.width / page.width, AREA.height / page.height);
  const box = page.image;
  const [w, h] = (sideways ? [box.height, box.width] : [box.width, box.height]).map((n) => n * scale);
  return (
    <span
      className="relative block overflow-hidden bg-paper outline outline-border-default"
      style={{ width: page.width * scale, height: page.height * scale }}
    >
      <img
        src={url}
        alt=""
        draggable={false}
        className="absolute max-w-none"
        style={{
          width: w,
          height: h,
          left: (box.x + box.width / 2) * scale,
          top: (box.y + box.height / 2) * scale,
          transform: `translate(-50%, -50%) rotate(${image.rotation}deg)`,
        }}
      />
    </span>
  );
}

function CardButton({ icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex size-6 shrink-0 items-center justify-center text-icon-default hover:bg-bg-hover"
    >
      <Icon icon={icon} size={14} />
    </button>
  );
}

function ImagePage({ image, index, setup }: { image: BoardImage; index: number; setup: PageSetup }) {
  const { rotate, remove } = useImageBoard.getState();
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: image.key });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: transform ? `translate(${transform.x}px, ${transform.y}px)` : undefined, transition }}
      className={`relative flex flex-col border bg-bg-base ${isDragging ? "z-10 border-border-signal" : "border-border-default"}`}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Move page ${index + 1}, ${image.name}`}
        className="flex h-53 items-center justify-center bg-bg-panel"
      >
        <PagePreview image={image} setup={setup} />
      </button>
      <div className="flex items-center gap-1 py-1 pr-1 pl-2.5">
        <span className="t-mono-caps shrink-0 pr-1 text-text-signal">{String(index + 1).padStart(2, "0")}</span>
        <span className="t-label-md min-w-0 flex-1 truncate text-text-primary" title={image.path}>
          {image.name}
        </span>
        <CardButton icon={RotateCw} label={`Turn ${image.name}`} onClick={() => rotate(image.key)} />
        <CardButton icon={X} label={`Remove ${image.name}`} onClick={() => remove(image.key)} />
      </div>
    </li>
  );
}

function Board({ images, setup }: { images: BoardImage[]; setup: PageSetup }) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 3 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  // Spoken by screen readers while a page is moved.
  const at = (id: string | number) => images.findIndex((i) => i.key === id);
  const nameOf = (id: string | number) => images[at(id)]?.name ?? "image";
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}.`,
    onDragOver: ({ active, over }) => (over ? `${nameOf(active.id)} is over page ${at(over.id) + 1}.` : undefined),
    onDragEnd: ({ active, over }) => `${nameOf(active.id)} dropped${over ? ` at page ${at(over.id) + 1}` : ""}.`,
    onDragCancel: ({ active }) => `${nameOf(active.id)} was put back.`,
  };
  if (images.length === 0) {
    return <p className="t-body-sm m-auto text-text-secondary">Add images or drop them here. Each one becomes a page.</p>;
  }
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      accessibility={{ announcements, container: document.body }}
      onDragEnd={({ active, over }) => {
        if (over) useImageBoard.getState().move(String(active.id), String(over.id));
      }}
    >
      <SortableContext items={images.map((i) => i.key)} strategy={rectSortingStrategy}>
        <ul className="m-0 grid min-h-0 flex-1 list-none grid-cols-[repeat(auto-fill,minmax(calc(var(--spacing)*48),1fr))] content-start gap-3.5 overflow-y-auto px-6 pt-1 pb-6">
          {images.map((image, index) => (
            <ImagePage key={image.key} image={image} index={index} setup={setup} />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function ImagesInspector({ images, setup }: { images: BoardImage[]; setup: PageSetup }) {
  const { patch } = useImageBoard.getState();
  useImageBoard((s) => s.outName); // the name below depends on it
  const set = (change: Partial<PageSetup>) => patch({ setup: { ...setup, ...change } });
  const count = images.length;
  const name = imagesPdfName();
  return (
    <ToolInspector
      title="Images to PDF"
      hint="ONE PAGE PER IMAGE"
      footer={
        <JobAction
          docId={IMAGES_ID}
          tools={["images-to-pdf"]}
          icon={FileImage}
          label={`Make PDF with ${count} ${count === 1 ? "page" : "pages"}`}
          target={name}
          disabled={count === 0 || images.some((i) => !i.file)}
          onRun={() => void saveImagesPdf()}
        />
      }
    >
      <InspectorSection label={`IMAGES · ${count}`}>
        <Button variant="secondary" icon={ImagePlus} onClick={() => void startImages()} className="w-full">
          Add images
        </Button>
      </InspectorSection>
      <InspectorSection label="PAGE SIZE">
        <Segmented
          label="Page size"
          value={setup.a4 ? "a4" : "image"}
          options={[
            { value: "image", label: "Same as image" },
            { value: "a4", label: "A4" },
          ]}
          onChange={(v) => set({ a4: v === "a4" })}
        />
        {setup.a4 && (
          <>
            <SelectRow label="Orientation" value={setup.orientation} options={ORIENTATIONS} onChange={(orientation) => set({ orientation })} />
            <SelectRow
              label="Margin"
              value={setup.marginMm}
              options={MARGINS.map((value) => ({ value, label: value === 0 ? "None" : `${value} mm` }))}
              onChange={(marginMm) => set({ marginMm })}
            />
          </>
        )}
      </InspectorSection>
      <InspectorSection label="OUTPUT">
        <Field label="File name" value={name} commit={(text) => patch({ outName: text.trim() || null })} />
        <p className="t-body-sm text-text-secondary">Photos keep their full quality. Location and camera details are left out.</p>
      </InspectorSection>
    </ToolInspector>
  );
}

/** Images to PDF. Not in Figma: built from the merge board and its inspector. */
export function ImagesToPdf() {
  const images = useImageBoard((s) => s.images);
  const setup = useImageBoard((s) => s.setup);
  const done = useDoneJob(IMAGES_ID, ["images-to-pdf"]);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 gap-px bg-border-default">
      <section className="flex min-w-0 flex-1 flex-col gap-3 bg-bg-raised pt-3" aria-label="Pages">
        <p className="t-mono-caps shrink-0 truncate px-6 text-text-secondary">
          {images.length > 0 ? "ORDER HERE = ORDER IN THE PDF · DRAG TO MOVE" : "NO IMAGES YET"}
        </p>
        <Board images={images} setup={setup} />
      </section>
      {done ? <DonePanel job={done} /> : <ImagesInspector images={images} setup={setup} />}
    </div>
  );
}
