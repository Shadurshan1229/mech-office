import { useEffect } from "react";
import { PenTool, Pencil, Trash2, Type, Upload } from "lucide-react";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { useSign } from "../../store/sign";
import { useSignatures } from "../../store/signatures";
import { confirmRemove } from "../pdf/tools/sign/confirmRemove";
import { NewSignature } from "../pdf/tools/sign/NewSignature";
import { Group, Row } from "./parts";

const savedOn = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
};

/** The same signatures as in the Sign tool, without needing a PDF. */
export function SignaturesPage() {
  const list = useSignatures((s) => s.list);
  const creating = useSign((s) => s.creating);
  const { setCreating } = useSign.getState();
  useEffect(() => () => useSign.getState().setCreating(null), []);

  return (
    <>
      <Group label={`SAVED SIGNATURES · ${list.length}`}>
        {list.length === 0 && (
          <div className="flex flex-col items-center gap-2 bg-bg-base p-10 text-center">
            <Icon icon={PenTool} size={24} className="text-icon-default" />
            <p className="t-label-lg m-0 text-text-primary">No signatures yet</p>
            <p className="t-body-sm m-0 text-text-secondary">Make one below. After that, signing is one click on the page.</p>
          </div>
        )}
        {list.map((s) => (
          <div key={s.id} className="flex items-center gap-4 bg-bg-base px-4.5 py-3.5">
            <span className="flex h-13 w-45 shrink-0 items-center justify-center border border-border-default bg-paper px-2">
              <img src={s.url} alt="" draggable={false} className="max-h-11 max-w-full" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.75">
              <p className="t-label-lg m-0 truncate text-text-primary">{s.name}</p>
              <p className="t-mono-caps m-0 text-text-secondary">{[s.kind, savedOn(s.createdAt)].filter(Boolean).join(" · ")}</p>
            </div>
            <Button variant="secondary" icon={Trash2} aria-label={`Delete ${s.name}`} onClick={() => void confirmRemove(s)}>
              Delete
            </Button>
          </div>
        ))}
      </Group>
      <Group label="NEW SIGNATURE">
        <Row title="Add a signature" hint="Stored on this device only. It is never uploaded or synced.">
          <Button variant="secondary" icon={Pencil} onClick={() => setCreating({ mode: "draw" })}>
            Draw
          </Button>
          <Button variant="secondary" icon={Type} onClick={() => setCreating({ mode: "type" })}>
            Type
          </Button>
          <Button variant="secondary" icon={Upload} onClick={() => setCreating({ mode: "import" })}>
            Import
          </Button>
        </Row>
      </Group>
      {creating && <NewSignature {...creating} />}
    </>
  );
}
