import { Icon } from "../../components/Icon";
import { TOOL_GROUPS, type ToolTileDef } from "./tools";

/** PDF / Tool tile (Figma 126:610). Not wired in Phase 1. */
function ToolTile({ tool }: { tool: ToolTileDef }) {
  return (
    <button
      type="button"
      className="flex min-w-0 flex-col items-start gap-2.5 border border-border-default bg-bg-base p-3.5 text-left transition-colors duration-150 hover:bg-bg-hover"
    >
      <span className="flex w-full items-center">
        <span className="flex size-8 items-center justify-center bg-bg-hover">
          <Icon icon={tool.icon} className="text-icon-default" />
        </span>
        <span className="flex-1" />
        <span className="t-mono-caps text-text-muted">{tool.key}</span>
      </span>
      <span className="t-label-lg text-text-primary">{tool.name}</span>
      <span className="t-body-sm text-text-secondary">{tool.blurb}</span>
    </button>
  );
}

export function ToolGrid() {
  return (
    <>
      {TOOL_GROUPS.map((group) => (
        <section key={group.label} className="flex w-full flex-col gap-2.5">
          <p className="t-mono-caps text-text-muted">{group.label}</p>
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
