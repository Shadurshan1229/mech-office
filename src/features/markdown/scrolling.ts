import type { EditorView } from "@codemirror/view";

/** Keeps the editor and the page at the same place. Places are lines of the text, with parts of a line. */

const atEnd = (el: HTMLElement) => el.scrollTop + el.clientHeight >= el.scrollHeight - 2;

function lineInEditor(view: EditorView): number {
  const top = view.scrollDOM.scrollTop - view.documentPadding.top;
  const block = view.lineBlockAtHeight(Math.max(top, 0));
  return view.state.doc.lineAt(block.from).number + Math.min(Math.max((top - block.top) / block.height, 0), 1);
}

function showInEditor(view: EditorView, line: number): void {
  const number = Math.min(Math.max(Math.floor(line), 1), view.state.doc.lines);
  const block = view.lineBlockAt(view.state.doc.line(number).from);
  view.scrollDOM.scrollTop = line <= 1 ? 0 : block.top + (line - number) * block.height + view.documentPadding.top;
}

/** Where the parts of the page begin: [line, pixels from the top]. */
function parts(page: HTMLElement, lines: number): [number, number][] {
  const zero = page.getBoundingClientRect().top - page.scrollTop;
  const found: [number, number][] = [[1, 0]];
  for (const el of page.querySelectorAll<HTMLElement>("[data-line]")) {
    const line = Number(el.dataset.line);
    const top = el.getBoundingClientRect().top - zero;
    const [lastLine, lastTop] = found.at(-1)!;
    if (line > lastLine && top > lastTop) found.push([line, top]);
  }
  found.push([lines + 1, page.scrollHeight]);
  return found;
}

/** Looks `value` up in one column and gives back the other one, with steps in between. */
export function between(points: [number, number][], from: 0 | 1, value: number): number {
  const to = from === 0 ? 1 : 0;
  const next = points.findIndex((p) => p[from] > value);
  if (next === 0) return points[0]![to];
  if (next === -1) return points.at(-1)![to];
  const [a, b] = [points[next - 1]!, points[next]!];
  return a[to] + ((value - a[from]) / (b[from] - a[from])) * (b[to] - a[to]);
}

export function pageFollows(view: EditorView, page: HTMLElement): void {
  if (atEnd(view.scrollDOM) && view.scrollDOM.scrollTop > 0) page.scrollTop = page.scrollHeight;
  else page.scrollTop = between(parts(page, view.state.doc.lines), 0, lineInEditor(view));
}

export function editorFollows(view: EditorView, page: HTMLElement): void {
  showInEditor(view, between(parts(page, view.state.doc.lines), 1, page.scrollTop));
}
