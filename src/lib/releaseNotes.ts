/**
 * The list items of a release text, without Markdown signs. The text comes from the internet,
 * so it is only ever shown as plain text, and not more than fits.
 */
export function noteLines(markdown: string | null, most = 6): string[] {
  return (markdown ?? "")
    .split(/\r?\n/)
    .flatMap((line) => /^\s*[-*]\s+(.+)$/.exec(line)?.[1] ?? [])
    .map((line) => line.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*|`/g, "").trim().slice(0, 200))
    .filter(Boolean)
    .slice(0, most);
}
