import { FolderOpen } from "lucide-react";
import { Checkbox } from "../../../components/Checkbox";
import { Field } from "../../../components/Field";
import { Icon } from "../../../components/Icon";
import { fileName } from "../../../lib/format";
import { templateError } from "../../../lib/images";
import { folderOf } from "../../../lib/outputName";
import type { SaveTo } from "../../../store/extractImages";
import { pickFolder } from "../../../store/saveActions";
import { InspectorSection } from "./Inspector";

/** Folder, file names, and what happens afterwards (Figma 130:1651). */
export function SaveToSection({
  value,
  folder,
  needed,
  onChange,
}: {
  value: SaveTo;
  /** Where the files will go, chosen or not. */
  folder: string;
  /** Parts of the name that keep the files apart. One of them has to stay. */
  needed: string[];
  onChange: (value: SaveTo) => void;
}) {
  const pick = async () => {
    const picked = await pickFolder(value.folder ?? folderOf(folder));
    if (picked !== null) onChange({ ...value, folder: picked });
  };
  const last = fileName(folder);
  return (
    <InspectorSection label="SAVE TO">
      <div className="flex flex-col gap-1.5">
        <span className="t-label-lg text-text-secondary">Folder</span>
        <button
          type="button"
          aria-label={`Folder: ${folder}. Choose another one`}
          title={folder}
          onClick={() => void pick()}
          className="t-mono-sm flex items-center gap-2 border border-border-default bg-bg-base px-2.5 py-2 text-left text-text-primary transition-colors duration-150 hover:bg-bg-hover"
        >
          {/* The end of a long path says more than its start, so only the start is cut. */}
          <span className="flex min-w-0 flex-1">
            <span className="min-w-6 truncate">{folder.slice(0, folder.length - last.length)}</span>
            <span className="max-w-full shrink-0 truncate">{last}</span>
          </span>
          <Icon icon={FolderOpen} size={14} className="shrink-0 text-icon-default" />
        </button>
      </div>
      <Field
        label="Naming"
        value={value.template}
        commit={(text) => {
          const error = templateError(text, needed);
          if (error) return error;
          onChange({ ...value, template: text.trim() });
        }}
      />
      <Checkbox
        label="Open folder when done"
        checked={value.openFolder}
        onChange={(openFolder) => onChange({ ...value, openFolder })}
      />
    </InspectorSection>
  );
}
