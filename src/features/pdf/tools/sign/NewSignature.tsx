import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Check, Pencil, Type, Undo2, Upload, type LucideIcon } from "lucide-react";
import { Button } from "../../../../components/Button";
import { Checkbox } from "../../../../components/Checkbox";
import { Icon } from "../../../../components/Icon";
import { Modal } from "../../../../components/Modal";
import { importSignature, toEngineError, type SignatureKind } from "../../../../lib/engine";
import { fileName } from "../../../../lib/format";
import {
  drawStrokes,
  drawTyped,
  HANDS,
  INKS,
  loadHands,
  SIGNATURE_PX,
  toPng,
  WEIGHTS,
  type Hand,
  type Stroke,
} from "../../../../lib/ink";
import { useSign, type NewMode } from "../../../../store/sign";
import { useSignatures } from "../../../../store/signatures";
import { DrawPad } from "./DrawPad";

const MODES: { mode: NewMode; name: string; icon: LucideIcon; kind: SignatureKind }[] = [
  { mode: "draw", name: "Draw", icon: Pencil, kind: "drawn" },
  { mode: "type", name: "Type", icon: Type, kind: "typed" },
  { mode: "import", name: "Import image", icon: Upload, kind: "imported" },
];

const FIELD = "t-mono-sm w-full border border-border-default bg-bg-base px-2.5 py-2 text-text-primary placeholder:text-text-muted";
const Rule = () => <span aria-hidden className="h-4.5 w-px shrink-0 bg-border-default" />;

/** Small square choice: full signal border when selected. */
function Choice({
  label,
  selected,
  onSelect,
  className,
  children,
}: {
  label: string;
  selected: boolean;
  onSelect: () => void;
  className: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      title={label}
      onClick={onSelect}
      className={`flex items-center justify-center border transition-colors duration-150 ${className} ${
        selected ? "border-border-signal" : "border-border-default hover:border-border-strong"
      }`}
    >
      {children}
    </button>
  );
}

function InkChoice({ color, onChange }: { color: string; onChange: (color: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Ink" className="flex shrink-0 items-center gap-2">
      <span className="t-mono-caps text-text-secondary">INK</span>
      {INKS.map((ink) => (
        <Choice
          key={ink.name}
          label={ink.name}
          selected={ink.color === color}
          onSelect={() => onChange(ink.color)}
          className="size-5.5 bg-paper"
        >
          <svg aria-hidden viewBox="0 0 14 14" className="size-3.5">
            <circle cx="7" cy="7" r="7" fill={ink.color} />
          </svg>
        </Choice>
      ))}
    </div>
  );
}

type Picked = { png: Uint8Array<ArrayBuffer>; url: string; opaque: boolean };

/** Reads the chosen picture again whenever the file or the background switch changes. */
function useImport(path: string | undefined, clearBackground: boolean) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    let current = true;
    let url: string | null = null;
    setError(null);
    importSignature(path, clearBackground)
      .then(({ png, opaque }) => {
        if (!current) return;
        url = URL.createObjectURL(new Blob([png], { type: "image/png" }));
        setPicked({ png, url, opaque });
      })
      .catch((e: unknown) => {
        if (!current) return;
        setPicked(null);
        setError(toEngineError(e).message);
      });
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, clearBackground]);
  return { picked, error };
}

function Preview({ url, alt, empty }: { url: string | null; alt: string; empty: string }) {
  return (
    <div className="flex h-52.5 items-center justify-center border border-border-default bg-paper p-5">
      {url ? (
        <img src={url} alt={alt} draggable={false} className="max-h-full max-w-full" />
      ) : (
        <span className="t-mono-caps text-text-muted">{empty}</span>
      )}
    </div>
  );
}

/** New signature (Figma 135:2546): draw, type or import. */
export function NewSignature({ mode, file }: { mode: NewMode; file?: string }) {
  const setCreating = useSign((s) => s.setCreating);
  const add = useSignatures((s) => s.add);
  const count = useSignatures((s) => s.list.length);
  const close = useCallback(() => setCreating(null), [setCreating]);

  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [color, setColor] = useState<string>(INKS[0].color);
  const [pen, setPen] = useState<number>(WEIGHTS[1].width);
  const [text, setText] = useState("");
  const [hand, setHand] = useState<Hand>(HANDS[0]);
  const [handsReady, setHandsReady] = useState(false);
  const [clearBackground, setClearBackground] = useState(true);
  const { picked, error: importError } = useImport(file, clearBackground);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadHands().finally(() => setHandsReady(true));
  }, []);

  const typed = useMemo(
    () => (handsReady && text.trim() ? drawTyped(text, hand, color).toDataURL() : null),
    [handsReady, text, hand, color],
  );

  const suggested =
    mode === "type" && text.trim()
      ? text.trim()
      : mode === "import" && file
        ? fileName(file).replace(/\.(png|jpe?g)$/i, "")
        : `Signature ${count + 1}`;
  const ready = mode === "draw" ? strokes.length > 0 : mode === "type" ? typed !== null : picked !== null;

  const chooseFile = async () => {
    const path = await open({ filters: [{ name: "Image", extensions: ["png", "jpg", "jpeg"] }] }).catch(() => null);
    if (path) setCreating({ mode: "import", file: path });
  };

  const picture = async (): Promise<Uint8Array> => {
    if (mode === "draw") return toPng(drawStrokes(strokes, color, pen));
    if (mode === "type") return toPng(drawTyped(text, hand, color));
    return picked!.png;
  };

  const save = async () => {
    if (!ready || saving) return;
    setSaving(true);
    setError(null);
    try {
      const failure = await add(name.trim() || suggested, MODES.find((m) => m.mode === mode)!.kind, await picture());
      if (failure === null) return close();
      setError(failure);
    } catch (e) {
      setError(toEngineError(e).message);
    }
    setSaving(false);
  };

  const message = error ?? (mode === "import" ? importError : null);

  return (
    <Modal title="New signature" hint="SAVED IN APP DATA · NEVER SYNCED" onClose={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="flex flex-col gap-4 px-5 py-4.5">
          <div role="radiogroup" aria-label="How to make it" className="flex border border-border-default">
            {MODES.map((m) => (
              <button
                key={m.mode}
                type="button"
                role="radio"
                aria-checked={m.mode === mode}
                onClick={() => setCreating({ mode: m.mode, file })}
                className={`t-label-md flex flex-1 items-center justify-center gap-2 py-2.25 transition-colors duration-150 ${
                  m.mode === mode ? "bg-bg-inverse text-text-inverse" : "text-text-secondary hover:bg-bg-hover"
                }`}
              >
                <Icon icon={m.icon} size={14} />
                {m.name}
              </button>
            ))}
          </div>

          {mode === "draw" && (
            <>
              <DrawPad strokes={strokes} color={color} width={pen} onStroke={(s) => setStrokes((all) => [...all, s])} />
              <div className="flex h-10 items-center gap-4">
                <InkChoice color={color} onChange={setColor} />
                <Rule />
                <div role="radiogroup" aria-label="Weight" className="flex items-center gap-2">
                  <span className="t-mono-caps text-text-secondary">WEIGHT</span>
                  {WEIGHTS.map((w) => (
                    <Choice
                      key={w.name}
                      label={w.name}
                      selected={w.width === pen}
                      onSelect={() => setPen(w.width)}
                      className="h-5.5 w-7"
                    >
                      <span className="w-3.5 bg-text-primary" style={{ height: w.sample }} />
                    </Choice>
                  ))}
                </div>
                <span className="flex-1" />
                <div className="-mr-3 flex">
                  <Button
                    variant="ghost"
                    icon={Undo2}
                    disabled={strokes.length === 0}
                    onClick={() => setStrokes((all) => all.slice(0, -1))}
                  >
                    Undo stroke
                  </Button>
                  <Button variant="ghost" disabled={strokes.length === 0} onClick={() => setStrokes([])}>
                    Clear
                  </Button>
                </div>
              </div>
            </>
          )}

          {mode === "type" && (
            <>
              <Preview url={typed} alt={`Preview of ${text}`} empty="TYPE YOUR NAME BELOW" />
              <div className="flex h-10 items-center gap-4">
                <InkChoice color={color} onChange={setColor} />
                <Rule />
                <div role="radiogroup" aria-label="Handwriting" className="flex min-w-0 flex-1 items-center gap-2">
                  {HANDS.map((h) => (
                    <Choice
                      key={h}
                      label={h}
                      selected={h === hand}
                      onSelect={() => setHand(h)}
                      className="h-10 min-w-0 flex-1 bg-paper px-2"
                    >
                      <span className="truncate px-1 text-base" style={{ fontFamily: `"${h}", cursive`, color }}>
                        {text.trim() || "Signature"}
                      </span>
                    </Choice>
                  ))}
                </div>
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="t-label-lg text-text-secondary">Text</span>
                <input
                  autoFocus
                  data-first
                  value={text}
                  maxLength={60}
                  spellCheck={false}
                  placeholder="Your name or initials"
                  onChange={(e) => setText(e.target.value)}
                  className={FIELD}
                />
              </label>
            </>
          )}

          {mode === "import" && (
            <>
              <Preview url={picked?.url ?? null} alt="The imported signature" empty="A PNG OR JPG OF YOUR SIGNATURE ON PAPER" />
              <div className="flex h-10 items-center gap-4">
                <Button variant="secondary" icon={Upload} onClick={() => void chooseFile()}>
                  {file ? "Choose another" : "Choose image"}
                </Button>
                {picked?.opaque && (
                  <Checkbox label="Remove paper background" checked={clearBackground} onChange={setClearBackground} />
                )}
              </div>
            </>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="t-label-lg text-text-secondary">Name</span>
            <input
              value={name}
              maxLength={80}
              spellCheck={false}
              placeholder={suggested}
              onChange={(e) => setName(e.target.value)}
              className={FIELD}
            />
          </label>
          {message && (
            <p role="alert" className="t-body-sm m-0 text-text-error">
              {message}
            </p>
          )}
        </div>
        <div aria-hidden className="h-px bg-border-default" />
        <footer className="flex items-center gap-2 bg-bg-raised px-5 py-3.5">
          <span className="t-mono-caps flex-1 text-text-secondary">
            {mode !== "import"
              ? `TRANSPARENT PNG · ${SIGNATURE_PX.width} × ${SIGNATURE_PX.height}`
              : picked?.opaque && !clearBackground
                ? "PNG · KEEPS ITS BACKGROUND"
                : "TRANSPARENT PNG"}
          </span>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" icon={Check} disabled={!ready || saving}>
            Save signature
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
