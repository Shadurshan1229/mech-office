import { useEffect, useState } from "react";
import { toEngineError } from "../../lib/engine";
import { openOffice, readOfficeDraft } from "../../lib/officeFile";
import type { OfficeDoc } from "../../store/office";

/** The content of a document when its editor starts: unsaved work first, then our copy, then the opened file. */
export function useOfficeBytes(doc: OfficeDoc, blank: () => Promise<Uint8Array>): { bytes: Uint8Array | null; error: string | null } {
  const [state, setState] = useState<{ bytes: Uint8Array | null; error: string | null }>({ bytes: null, error: null });
  useEffect(() => {
    let current = true;
    const path = doc.copy ?? doc.source;
    const load = async () => (doc.draftVersion !== null ? readOfficeDraft(doc.id) : path === null ? blank() : openOffice(path));
    load().then(
      (bytes) => current && setState({ bytes, error: null }),
      (e) => current && setState({ bytes: null, error: toEngineError(e).message }),
    );
    return () => {
      current = false;
    };
    // Only once: from here on, the editor has the content.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id]);
  return state;
}
