import { useEffect, useState } from "react";
import { pageLinks, type PageLink } from "../../../lib/engine";
import { useDocuments } from "../../../store/documents";
import { useUi } from "../../../store/ui";

const part = (n: number) => `${n * 100}%`;

/** The links of a page, laid over its picture. */
export function LinkLayer({ docId, index }: { docId: string; index: number }) {
  const [links, setLinks] = useState<PageLink[]>([]);
  useEffect(() => {
    let current = true;
    // Without its links, a page can still be read.
    pageLinks(docId, index).then((found) => current && setLinks(found), () => {});
    return () => {
      current = false;
    };
  }, [docId, index]);

  return links.map(({ area: [left, top, width, height], address, page }, i) => {
    const label = address ?? `Page ${page! + 1}`;
    return (
      <button
        key={i}
        type="button"
        role="link"
        aria-label={label}
        title={label}
        onClick={() => (address ? useUi.getState().askLink(address) : useDocuments.getState().goToPage(docId, page!))}
        className="absolute cursor-pointer hover:bg-bg-signal-subtle"
        style={{ left: part(left), top: part(top), width: part(width), height: part(height) }}
      />
    );
  });
}
