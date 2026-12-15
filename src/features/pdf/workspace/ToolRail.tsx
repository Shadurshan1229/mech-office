import { Droplet, GitMerge, Images, LayoutGrid, Lock, PenTool, Scissors, Shrink, Type, type LucideIcon } from "lucide-react";
import { Icon } from "../../../components/Icon";
import { AppearanceMenu } from "../../../shell/AppearanceMenu";

/** Tools that are not built yet. Each becomes a button in its own phase. */
const LATER: { name: string; icon: LucideIcon }[] = [
  { name: "Merge", icon: GitMerge },
  { name: "Split", icon: Scissors },
  { name: "Compress", icon: Shrink },
  { name: "Edit", icon: Type },
  { name: "Sign", icon: PenTool },
  { name: "Watermark", icon: Droplet },
  { name: "Extract images", icon: Images },
  { name: "Protect", icon: Lock },
];

/** Tool rail (Figma 129:1016). Active tool = full signal border on a subtle fill. */
export function ToolRail() {
  return (
    <nav className="flex shrink-0 flex-col items-center gap-1 bg-bg-base px-2 py-2.5" aria-label="Tools">
      <span
        title="Pages"
        aria-current="true"
        className="flex size-10 items-center justify-center border border-border-signal bg-bg-signal-subtle text-icon-active"
      >
        <Icon icon={LayoutGrid} size={18} />
      </span>
      {LATER.map((tool) => (
        <button
          key={tool.name}
          type="button"
          disabled
          aria-label={tool.name}
          title={`${tool.name} (not available yet)`}
          className="flex size-10 items-center justify-center text-icon-muted"
        >
          <Icon icon={tool.icon} size={18} />
        </button>
      ))}
      <span className="flex-1" />
      <AppearanceMenu placement="rail" />
    </nav>
  );
}
