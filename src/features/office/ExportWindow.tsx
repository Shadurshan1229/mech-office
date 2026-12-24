import { useState, type ReactNode } from "react";
import { Button } from "../../components/Button";
import { Checkbox } from "../../components/Checkbox";
import { Modal } from "../../components/Modal";
import { Segmented } from "../../components/Segmented";
import type { JobResult } from "../../lib/engine";
import { openInTool } from "../../shell/openFiles";
import { useJob } from "../../store/job";
import type { OfficeDoc } from "../../store/office";
import { resolvePath } from "../../store/saveActions";
import { useUi } from "../../store/ui";

export type ExportFormat = {
  id: string;
  label: string;
  hint: string;
  extension: string;
  /** Name of the type in the save dialog. */
  kind: string;
  run: (jobId: string, outPath: string) => Promise<JobResult>;
  /** Choices for this type, under its hint. */
  options?: ReactNode;
};

async function exportDocument(doc: OfficeDoc, format: ExportFormat, openAfter: boolean): Promise<void> {
  if (useJob.getState().job?.status === "running") return;
  const name = `${doc.name.replace(/\.[^.]+$/, "")}.${format.extension}`;
  const outPath = await resolvePath(doc.copy ?? doc.source, name, false, { name: format.kind, extensions: [format.extension] });
  if (outPath === null) return;
  const result = await useJob.getState().run("office", doc.id, (jobId) => format.run(jobId, outPath));
  if (!result) return useUi.getState().showNotice(`${name} was not written: ${useJob.getState().job?.error ?? "unknown reason"}`);
  if (openAfter && format.extension === "pdf") await openInTool(result.outputPaths[0]!, "pages");
}

/** Export of Write, Grid and Deck. The first format is chosen at the start. */
export function ExportWindow({ doc, formats, onClose }: { doc: OfficeDoc; formats: ExportFormat[]; onClose: () => void }) {
  const [id, setId] = useState(formats[0]!.id);
  const [openAfter, setOpenAfter] = useState(false);
  const [busy, setBusy] = useState(false);
  const format = formats.find((f) => f.id === id)!;
  const run = async () => {
    setBusy(true);
    // Closes after a failure too: the reason is shown in the window behind.
    await exportDocument(doc, format, openAfter).finally(onClose);
  };
  return (
    <Modal title="Export" hint={doc.name} onClose={onClose}>
      <div className="flex flex-col gap-5 p-5">
        <div className="flex flex-col gap-2">
          <Segmented label="File type" value={id} options={formats.map((f) => ({ value: f.id, label: f.label }))} onChange={setId} />
          <p className="t-body-sm m-0 text-text-secondary">{format.hint}</p>
        </div>
        {format.options}
        {format.extension === "pdf" && <Checkbox label="Open the PDF in the PDF tools" checked={openAfter} onChange={setOpenAfter} />}
      </div>
      <div aria-hidden className="h-px bg-border-default" />
      <footer className="flex justify-end gap-2 p-4">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="signal" data-first disabled={busy} onClick={() => void run()}>
          {busy ? "Exporting" : "Export"}
        </Button>
      </footer>
    </Modal>
  );
}
