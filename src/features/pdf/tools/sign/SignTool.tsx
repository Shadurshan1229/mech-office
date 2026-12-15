import { useCallback, useEffect } from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import { FileCheck, Pencil, Type, Upload, X } from "lucide-react";
import { Button } from "../../../../components/Button";
import { Checkbox } from "../../../../components/Checkbox";
import { Icon } from "../../../../components/Icon";
import type { Signature } from "../../../../lib/engine";
import { formatPageSize } from "../../../../lib/format";
import { natural } from "../../../../lib/sign";
import type { OpenDocument } from "../../../../store/documents";
import { useJob } from "../../../../store/job";
import { saveSigned, signedName } from "../../../../store/saveActions";
import { useSign, type SignOptions } from "../../../../store/sign";
import { ratioOf, useSignatures } from "../../../../store/signatures";
import { DonePanel } from "../../done/DonePanel";
import { Canvas } from "../../workspace/Canvas";
import { ThumbColumn } from "../../workspace/ThumbColumn";
import { InspectorSection, ToolInspector } from "../Inspector";
import { JobAction, useDoneJob } from "../JobAction";
import { NewSignature } from "./NewSignature";
import { PlacementLayer } from "./PlacementLayer";

async function confirmRemove(signature: Signature): Promise<void> {
  const sure = await ask("PDFs you already signed keep it. It is taken off pages that are not saved yet.", {
    title: `Delete ${signature.name}?`,
    kind: "warning",
    okLabel: "Delete signature",
    cancelLabel: "Keep",
  }).catch(() => false);
  if (sure) await useSignatures.getState().remove(signature.id);
}

/** A saved signature (Figma 128:1048). The selected one is what a click on a page places. */
function SignatureCard({ signature, selected }: { signature: Signature; selected: boolean }) {
  const select = useSignatures((s) => s.select);
  return (
    <div className="group relative">
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        onClick={() => select(signature.id)}
        className={`flex w-full flex-col gap-2 border px-3 pt-3 pb-2.5 text-left transition-colors duration-150 ${
          selected ? "border-border-signal bg-bg-signal-subtle" : "border-border-default bg-bg-base hover:bg-bg-hover"
        }`}
      >
        <span className="flex h-13 w-full items-center justify-center border border-border-default bg-paper px-2">
          <img src={signature.url} alt="" draggable={false} className="max-h-11 max-w-full" />
        </span>
        <span className="flex w-full items-center gap-2">
          <span className="t-label-md min-w-0 flex-1 truncate text-text-primary">{signature.name}</span>
          <span className="t-mono-caps text-text-secondary">{signature.kind}</span>
        </span>
      </button>
      <button
        type="button"
        aria-label={`Delete ${signature.name}`}
        title="Delete signature"
        onClick={() => void confirmRemove(signature)}
        className="absolute top-3.5 right-3.5 flex size-5 items-center justify-center bg-bg-inverse text-text-inverse opacity-0 transition-opacity duration-150 group-hover:opacity-100 hover:bg-bg-inverse-hover focus-visible:opacity-100"
      >
        <Icon icon={X} size={12} />
      </button>
    </div>
  );
}

/** Locking the shape again puts stretched signatures right. */
function straighten(doc: OpenDocument): void {
  const { placements, change } = useSign.getState();
  const { list } = useSignatures.getState();
  for (const p of placements[doc.docId] ?? []) {
    const signature = list.find((s) => s.id === p.signatureId);
    if (signature) {
      change(doc.docId, p.id, () => ({ ...p, box: natural(p.box, ratioOf(signature), doc.pageSizes[p.page]!) }));
    }
  }
}

function SignInspector({ doc }: { doc: OpenDocument }) {
  const list = useSignatures((s) => s.list);
  const selectedId = useSignatures((s) => s.selectedId);
  const options = useSign((s) => s.options);
  const placed = useSign((s) => s.placements[doc.docId]?.length ?? 0);
  const { setCreating, setOptions } = useSign.getState();
  const toggle = (key: keyof SignOptions) => ({
    checked: options[key],
    onChange: (value: boolean) => setOptions({ [key]: value }),
  });

  return (
    <ToolInspector
      title="Sign"
      hint="STORED ON THIS DEVICE ONLY"
      footer={
        <JobAction
          docId={doc.docId}
          tools={["sign"]}
          icon={FileCheck}
          label="Sign & save copy"
          target={placed > 0 ? signedName(doc.name) : undefined}
          note={list.length > 0 ? "CLICK ON A PAGE TO PLACE IT" : "ADD A SIGNATURE FIRST"}
          disabled={placed === 0}
          onRun={() => void saveSigned(doc.docId)}
        />
      }
    >
      <InspectorSection label={`SAVED SIGNATURES · ${list.length}`}>
        {list.length === 0 && (
          <p className="t-body-sm m-0 text-text-secondary">
            Make your signature once. After that, signing is one click on the page.
          </p>
        )}
        <div role="radiogroup" aria-label="Saved signatures" className="flex flex-col gap-2 empty:hidden">
          {list.map((s) => (
            <SignatureCard key={s.id} signature={s} selected={s.id === selectedId} />
          ))}
        </div>
        <div className="flex gap-2">
          {(
            [
              ["draw", "Draw", Pencil],
              ["type", "Type", Type],
              ["import", "Import", Upload],
            ] as const
          ).map(([mode, label, icon]) => (
            <Button key={mode} variant="secondary" icon={icon} onClick={() => setCreating({ mode })} className="min-w-0 flex-1 px-0!">
              {label}
            </Button>
          ))}
        </div>
      </InspectorSection>
      <InspectorSection label="PLACEMENT">
        <Checkbox label="Add date beside signature" {...toggle("addDate")} />
        <Checkbox
          label="Lock aspect ratio"
          checked={options.lockRatio}
          onChange={(lockRatio) => {
            setOptions({ lockRatio });
            if (lockRatio) straighten(doc);
          }}
        />
        <Checkbox label="Same spot on every page" {...toggle("everyPage")} />
      </InspectorSection>
      <InspectorSection label="ON SAVE">
        <Checkbox label="Flatten into page" {...toggle("flatten")} />
        <p className="t-body-sm m-0 text-text-secondary">
          {options.flatten
            ? "Flattened signatures cannot be moved or lifted out later."
            : "Other PDF programs can still move or delete the signature."}
        </p>
      </InspectorSection>
    </ToolInspector>
  );
}

/** Sign (Figma 128:751): click on a page to place a saved signature, then save a copy. */
export function SignTool({ doc }: { doc: OpenDocument }) {
  const { docId, pageSizes } = doc;
  const creating = useSign((s) => s.creating);
  const done = useDoneJob(docId, ["sign"]);
  const busy = useJob((s) => s.job?.status === "running");

  useEffect(() => {
    void useSign.getState().loadDate();
    return () => {
      useSign.getState().activate(null);
      useSign.getState().setCreating(null);
    };
  }, []);

  const overlay = useCallback(
    (page: number, px: number) => <PlacementLayer docId={docId} page={page} sizes={pageSizes} px={px} />,
    [docId, pageSizes],
  );

  return (
    <>
      <ThumbColumn doc={doc} />
      <div inert={busy} className="flex min-w-0 flex-1">
        <Canvas
          doc={doc}
          overlay={overlay}
          left={
            <span className="t-mono-caps min-w-0 truncate text-text-secondary">
              PAGE {doc.page + 1} · {formatPageSize(pageSizes[doc.page]!)} · CLICK TO PLACE
            </span>
          }
        />
      </div>
      {done ? <DonePanel job={done} /> : <SignInspector doc={doc} />}
      {creating && <NewSignature {...creating} />}
    </>
  );
}
