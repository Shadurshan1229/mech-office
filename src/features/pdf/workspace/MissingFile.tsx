import { FileX } from "lucide-react";
import { Button } from "../../../components/Button";
import { Icon } from "../../../components/Icon";
import { closeTab } from "../../../shell/openFiles";
import { useDocuments, type OpenDocument } from "../../../store/documents";

/** Says that an open file is not on disk any more. Goes away by itself when the file is back. */
export function MissingFile({ doc }: { doc: OpenDocument }) {
  const gone = useDocuments((s) => s.gone.has(doc.path));
  if (!gone) return null;
  return (
    <div className="shrink-0 bg-bg-base p-2">
      <div role="alert" className="flex items-center gap-3 border border-border-error bg-bg-error-subtle py-2 pr-2 pl-3">
        <Icon icon={FileX} className="shrink-0 text-text-error" />
        <p className="t-body-sm m-0 min-w-0 flex-1 break-words text-text-primary">
          {doc.name} was moved or deleted. You can still read it here, but tools cannot save from it until the file is back.
        </p>
        <Button variant="secondary" onClick={() => void closeTab(doc.docId)}>
          Close tab
        </Button>
      </div>
    </div>
  );
}
