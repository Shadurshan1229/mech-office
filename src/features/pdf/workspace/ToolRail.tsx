import { Droplet, GitMerge, Images, LayoutGrid, Lock, PenTool, Scissors, Shrink, Type, type LucideIcon } from "lucide-react";
import { Icon } from "../../../components/Icon";
import { AppearanceMenu } from "../../../shell/AppearanceMenu";
import { useUi, type Tool } from "../../../store/ui";

const TOOLS: { id: Tool; name: string; icon: LucideIcon }[] = [
  { id: "pages", name: "Pages", icon: LayoutGrid },
  { id: "merge", name: "Merge & organize", icon: GitMerge },
  { id: "split", name: "Split", icon: Scissors },
  { id: "compress", name: "Compress", icon: Shrink },
];

/** Tools that are not built yet. Each becomes a button in its own phase. */
const LATER: { name: string; icon: LucideIcon }[] = [
  { name: "Edit", icon: Type },
  { name: "Sign", icon: PenTool },
  { name: "Watermark", icon: Droplet },
  { name: "Extract images", icon: Images },
  { name: "Protect", icon: Lock },
];

/** Tool rail (Figma 129:1016). Active tool = full signal border on a subtle fill. */
export function ToolRail() {
  const active = useUi((s) => s.tool);
  const setTool = useUi((s) => s.setTool);
  return (
    <nav className="flex shrink-0 flex-col items-center gap-1 bg-bg-base px-2 py-2.5" aria-label="Tools">
      {TOOLS.map(({ id, name, icon }) => (
        <button
          key={id}
          type="button"
          title={name}
          aria-label={name}
          aria-current={id === active ? "true" : undefined}
          onClick={() => setTool(id)}
          className={`flex size-10 items-center justify-center border transition-colors duration-150 ${
            id === active
              ? "border-border-signal bg-bg-signal-subtle text-icon-active"
              : "border-transparent text-icon-default hover:bg-bg-hover"
          }`}
        >
          <Icon icon={icon} size={18} />
        </button>
      ))}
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
