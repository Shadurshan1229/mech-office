import { Settings } from "lucide-react";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { useUi } from "../store/ui";
import { MOD_LABEL } from "./platform";

/** Opens the Settings tab, from the launcher toolbar or the foot of the tool rail. */
export function SettingsButton({ placement = "toolbar" }: { placement?: "toolbar" | "rail" }) {
  const open = () => useUi.getState().setScreen("settings");
  if (placement === "toolbar") {
    return (
      <Button variant="ghost" icon={Settings} onClick={open}>
        Settings
      </Button>
    );
  }
  return (
    <button
      type="button"
      aria-label="Settings"
      title={`Settings (${MOD_LABEL} ,)`}
      onClick={open}
      className="flex size-10 items-center justify-center text-icon-default transition-colors duration-150 hover:bg-bg-hover"
    >
      <Icon icon={Settings} size={18} />
    </button>
  );
}
