import { useEffect } from "react";
import { Icon } from "../../components/Icon";
import { startImages, startTool } from "../../shell/openFiles";
import type { Tool } from "../../store/ui";
import { TILE_TOOL, TOOL_GROUPS, type ToolTileDef } from "./tools";

const start = (tool: Tool | "images") => void (tool === "images" ? startImages() : startTool(tool));

/** PDF / Tool tile (Figma 126:610). Asks for files, then opens them in the tool. */
function ToolTile({ tool }: { tool: ToolTileDef }) {
  const opens = TILE_TOOL[tool.id];
  return (
    <button
      type="button"
      disabled={!opens}
      title={opens ? undefined : "Not available yet"}
      onClick={() => opens && start(opens)}
      className="disabled:opacity-50 disabled:hover:bg-bg-base flex min-w-0 flex-col items-start gap-2.5 border border-border-default bg-bg-base p-3.5 text-left transition-colors duration-150 hover:bg-bg-hover"
    >
      <span className="flex w-full items-center">
        <span className="flex size-8 items-center justify-center bg-bg-hover">
          <Icon icon={tool.icon} className="text-icon-default" />
        </span>
        <span className="flex-1" />
        <span className="t-mono-caps text-text-secondary">{tool.key}</span>
      </span>
      <span className="t-label-lg text-text-primary">{tool.name}</span>
      <span className="t-body-sm text-text-secondary">{tool.blurb}</span>
    </button>
  );
}

/** The letter on a tile starts its tool. */
function useTileKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target instanceof HTMLInputElement) return;
      const tile = TOOL_GROUPS.flatMap((g) => g.tools).find((t) => t.key === e.key.toUpperCase());
      const tool = tile && TILE_TOOL[tile.id];
      if (tool) start(tool);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

export function ToolGrid() {
  useTileKeys();
  return (
    <>
      {TOOL_GROUPS.map((group) => (
        <section key={group.label} className="flex w-full flex-col gap-2.5">
          <p className="t-mono-caps text-text-secondary">{group.label}</p>
          <div className="grid w-full grid-cols-4 items-start gap-3">
            {group.tools.map((t) => (
              <ToolTile key={t.id} tool={t} />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
