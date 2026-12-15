import { useEffect } from "react";
import { plainLetter, TOOL_KEYS } from "../../lib/keys";
import { startImages, startTool } from "../../shell/openFiles";
import { activeDocument } from "../../store/documents";
import { useImageBoard } from "../../store/imageBoard";
import { useUi, type Tool } from "../../store/ui";
import { TILE_TOOL, TOOL_GROUPS } from "./tools";

/** Asks for files, then opens them in the tool. */
export const start = (tool: Tool | "images") => void (tool === "images" ? startImages() : startTool(tool));

function toolFor(letter: string): Tool | "images" | undefined {
  const tile = TOOL_GROUPS.flatMap((g) => g.tools).find((t) => t.key === letter);
  return tile && TILE_TOOL[tile.id];
}

/** The letter on a tile starts its tool. With a document in front, it switches that document to the tool. */
export function useToolKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const letter = plainLetter(e);
      const { screen, setScreen, setTool } = useUi.getState();
      if (!letter || (screen !== "launcher" && screen !== "workspace")) return;
      const reading = screen === "workspace" && activeDocument() !== null;
      const tool = reading && letter === TOOL_KEYS.pages ? "pages" : toolFor(letter);
      if (!tool) return;
      if (!reading) start(tool);
      else if (tool !== "images") setTool(tool);
      else if (useImageBoard.getState().images.length > 0) setScreen("images");
      else void startImages();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
