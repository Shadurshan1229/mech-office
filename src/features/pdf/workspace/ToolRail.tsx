import { Droplet, GitMerge, Image, Images, LayoutGrid, Lock, PenTool, Scissors, Shrink, Type, type LucideIcon } from "lucide-react";
import { Icon } from "../../../components/Icon";
import { TOOL_KEYS } from "../../../lib/keys";
import { SettingsButton } from "../../../shell/SettingsButton";
import { useUi, type Tool } from "../../../store/ui";

/** Without an id, a tool is not built yet. Each gets one in its own phase. */
const TOOLS: { id?: Tool; name: string; icon: LucideIcon }[] = [
  { id: "pages", name: "Pages", icon: LayoutGrid },
  { id: "merge", name: "Merge & organize", icon: GitMerge },
  { id: "split", name: "Split", icon: Scissors },
  { id: "compress", name: "Compress", icon: Shrink },
  { name: "Edit", icon: Type },
  { id: "sign", name: "Sign", icon: PenTool },
  { name: "Watermark", icon: Droplet },
  { id: "extract-images", name: "Extract images", icon: Images },
  { id: "pdf-to-images", name: "PDF to images", icon: Image },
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
          key={name}
          type="button"
          disabled={!id}
          title={id ? `${name} (${TOOL_KEYS[id]})` : `${name} (not available yet)`}
          aria-label={name}
          aria-current={id === active ? "true" : undefined}
          onClick={() => id && setTool(id)}
          className={`flex size-10 items-center justify-center border transition-colors duration-150 ${
            id === active
              ? "border-border-signal bg-bg-signal-subtle text-icon-active"
              : "border-transparent text-icon-default hover:bg-bg-hover disabled:text-icon-muted disabled:hover:bg-transparent"
          }`}
        >
          <Icon icon={icon} size={18} />
        </button>
      ))}
      <span className="flex-1" />
      <SettingsButton placement="rail" />
    </nav>
  );
}
