import { useEffect, useState } from "react";
import { Button } from "../components/Button";
import { Modal } from "../components/Modal";
import { openLink } from "../lib/engine";
import { useUi } from "../store/ui";

/** Shows where a link really leads before the browser opens (ADR-022). */
export function LinkWindow() {
  const link = useUi((s) => s.link);
  const close = useUi((s) => s.closeLink);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setError(null);
    setCopied(false);
  }, [link]);
  if (!link) return null;
  const mail = link.startsWith("mailto:");
  const host = mail ? "E-MAIL" : new URL(link).host;
  return (
    <Modal title={mail ? "Write to this address?" : "Open this link?"} hint={host} onClose={close}>
      <div className="flex flex-col gap-5 p-5">
        <p className="t-mono-sm m-0 max-h-40 overflow-y-auto bg-bg-raised p-3 break-all text-text-primary select-text">{link}</p>
        {error && (
          <p role="alert" className="t-body-sm m-0 text-text-error">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <p className="t-body-sm m-0 min-w-50 flex-1 text-text-secondary">
            {mail ? "Opens your mail program." : "Opens in your browser. Only open links you trust."}
          </p>
          <Button
            variant="ghost"
            onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true), (e) => setError(String(e)))}
          >
            {copied ? "Copied" : "Copy address"}
          </Button>
          <Button data-first onClick={() => openLink(link).then(close, (e) => setError(String(e)))}>
            Open
          </Button>
        </div>
      </div>
    </Modal>
  );
}
