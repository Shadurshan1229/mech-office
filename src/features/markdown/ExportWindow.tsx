import { useState } from "react";
import { Button } from "../../components/Button";
import { Checkbox } from "../../components/Checkbox";
import { Modal } from "../../components/Modal";
import { Segmented } from "../../components/Segmented";
import type { MarkdownDoc } from "../../store/markdown";
import { exportMarkdown, type ExportOptions, type Format } from "./exports";

const HINT: Record<Format, string> = {
  pdf: "Pages that look the same everywhere.",
  docx: "Headings, lists and tables stay editable in Word.",
  html: "One file with its pictures inside, for any browser.",
};

/** The last choice, until the app closes. */
let last: ExportOptions = { format: "pdf", paper: "a4", margin: "normal", pageNumbers: true, openAfter: false };

export function ExportWindow({ doc, onClose }: { doc: MarkdownDoc; onClose: () => void }) {
  const [options, setOptions] = useState(last);
  const [busy, setBusy] = useState(false);
  const change = (part: Partial<ExportOptions>) => setOptions((last = { ...options, ...part }));
  const { format } = options;

  const run = async () => {
    setBusy(true);
    // Closes after a failure too: the reason is shown in the window behind.
    await exportMarkdown(doc, options).finally(onClose);
  };

  return (
    <Modal title="Export" hint={doc.name} onClose={onClose}>
      <div className="flex flex-col gap-5 p-5">
        <div className="flex flex-col gap-2">
          <Segmented
            label="File type"
            value={format}
            options={[
              { value: "pdf", label: "PDF" },
              { value: "docx", label: "Word" },
              { value: "html", label: "HTML" },
            ]}
            onChange={(value) => change({ format: value })}
          />
          <p className="t-body-sm m-0 text-text-secondary">{HINT[format]}</p>
        </div>
        {format !== "html" && (
          <div className="flex gap-5">
            <div className="flex flex-1 flex-col gap-1.5">
              <span className="t-label-lg text-text-secondary">Paper</span>
              <Segmented
                label="Paper"
                value={options.paper}
                options={[
                  { value: "a4", label: "A4" },
                  { value: "letter", label: "Letter" },
                ]}
                onChange={(paper) => change({ paper })}
              />
            </div>
            {format === "pdf" && (
              <div className="flex flex-1 flex-col gap-1.5">
                <span className="t-label-lg text-text-secondary">Margins</span>
                <Segmented
                  label="Margins"
                  value={options.margin}
                  options={[
                    { value: "narrow", label: "Narrow" },
                    { value: "normal", label: "Normal" },
                    { value: "wide", label: "Wide" },
                  ]}
                  onChange={(margin) => change({ margin })}
                />
              </div>
            )}
          </div>
        )}
        {format === "pdf" && (
          <div className="flex flex-col gap-3">
            <Checkbox label="Page numbers" checked={options.pageNumbers} onChange={(pageNumbers) => change({ pageNumbers })} />
            <Checkbox label="Open the PDF in the PDF tools" checked={options.openAfter} onChange={(openAfter) => change({ openAfter })} />
          </div>
        )}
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
