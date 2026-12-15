/** Page plan logic for merge and organize. Pure: every function returns a new plan. */

export type Rotation = 0 | 90 | 180 | 270;

/** One output page (DATA_MODELS.md). `rotation` is added to the page's own rotation. */
export type PageRef = { sourceDocId: string; sourceIndex: number; rotation: Rotation };

/** `key` is unique per board, so a page and its duplicate can be told apart. */
export type PlanPage = PageRef & { key: string };

/** A file on the board. Pages can be dragged between sections, so it may hold other files' pages. */
export type Section = { docId: string; tag: string; pages: PlanPage[] };
export type Plan = Section[];

/** Where dragged pages land: before `index` in the section as shown. */
export type DropTarget = { docId: string; index: number };

let nextKey = 0;
const newKey = () => `p${nextKey++}`;

/** 0 is A, 25 is Z, 26 is AA. */
export function tagName(i: number): string {
  return (i >= 26 ? tagName(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));
}

/** Appends a file. Its tag stays the same for as long as it is on the board. */
export function addFile(plan: Plan, docId: string, pageCount: number): Plan {
  if (plan.some((s) => s.docId === docId)) return plan;
  let i = 0;
  while (plan.some((s) => s.tag === tagName(i))) i++;
  const pages = Array.from(
    { length: pageCount },
    (_, sourceIndex): PlanPage => ({ key: newKey(), sourceDocId: docId, sourceIndex, rotation: 0 }),
  );
  return [...plan, { docId, tag: tagName(i), pages }];
}

/** Takes a file off the board, with its pages wherever they were moved. Pages of other files stay. */
export function removeFile(plan: Plan, docId: string): Plan {
  const at = plan.findIndex((s) => s.docId === docId);
  if (at === -1) return plan;
  const guests = plan[at]!.pages.filter((p) => p.sourceDocId !== docId);
  return plan
    .filter((s) => s.docId !== docId)
    .map((s) => {
      const own = s.pages.filter((p) => p.sourceDocId !== docId);
      return { ...s, pages: [...own, ...guests.filter((g) => g.sourceDocId === s.docId)] };
    });
}

export function moveFile(plan: Plan, docId: string, toIndex: number): Plan {
  const from = plan.findIndex((s) => s.docId === docId);
  if (from === -1 || from === toIndex) return plan;
  const next = [...plan];
  const [section] = next.splice(from, 1);
  next.splice(toIndex, 0, section!);
  return next;
}

const mapPages = (plan: Plan, fn: (pages: PlanPage[]) => PlanPage[]): Plan =>
  plan.map((s) => ({ ...s, pages: fn(s.pages) }));

export const flatten = (plan: Plan): PlanPage[] => plan.flatMap((s) => s.pages);

export function rotatePages(plan: Plan, keys: ReadonlySet<string>): Plan {
  return mapPages(plan, (pages) =>
    pages.map((p) => (keys.has(p.key) ? { ...p, rotation: ((p.rotation + 90) % 360) as Rotation } : p)),
  );
}

/** Puts a copy right after each selected page. */
export function duplicatePages(plan: Plan, keys: ReadonlySet<string>): Plan {
  return mapPages(plan, (pages) => pages.flatMap((p) => (keys.has(p.key) ? [p, { ...p, key: newKey() }] : [p])));
}

export function deletePages(plan: Plan, keys: ReadonlySet<string>): Plan {
  return mapPages(plan, (pages) => pages.filter((p) => !keys.has(p.key)));
}

/** Moves the selected pages, in their current order, to one place. Returns the same plan if nothing moves. */
export function movePages(plan: Plan, keys: ReadonlySet<string>, target: DropTarget): Plan {
  const moving = flatten(plan).filter((p) => keys.has(p.key));
  if (moving.length === 0) return plan;
  const next = plan.map((s) => {
    if (s.docId !== target.docId) return { ...s, pages: s.pages.filter((p) => !keys.has(p.key)) };
    const before = s.pages.slice(0, target.index).filter((p) => !keys.has(p.key));
    const after = s.pages.slice(target.index).filter((p) => !keys.has(p.key));
    return { ...s, pages: [...before, ...moving, ...after] };
  });
  const same = next.every(
    (s, i) => s.pages.length === plan[i]!.pages.length && s.pages.every((p, j) => p.key === plan[i]!.pages[j]!.key),
  );
  return same ? plan : next;
}

/** Keyboard move: the selection goes one step back or forward, crossing into the next file at its edge. */
export function nudgePages(plan: Plan, keys: ReadonlySet<string>, direction: -1 | 1): Plan {
  const spots = plan.flatMap((s) => s.pages.map((p, index) => ({ docId: s.docId, index, key: p.key })));
  const chosen = spots.filter((s) => keys.has(s.key));
  const edge = direction < 0 ? chosen[0] : chosen.at(-1);
  if (!edge) return plan;
  const section = plan.findIndex((s) => s.docId === edge.docId);
  const inside = direction < 0 ? edge.index > 0 : edge.index < plan[section]!.pages.length - 1;
  if (inside) {
    return movePages(plan, keys, { docId: edge.docId, index: direction < 0 ? edge.index - 1 : edge.index + 2 });
  }
  const neighbour = plan[section + direction];
  if (!neighbour) return plan;
  return movePages(plan, keys, { docId: neighbour.docId, index: direction < 0 ? neighbour.pages.length : 0 });
}

/** Keys from `a` to `b` in board order, both included. */
export function keysBetween(plan: Plan, a: string, b: string): string[] {
  const keys = flatten(plan).map((p) => p.key);
  const i = keys.indexOf(a);
  const j = keys.indexOf(b);
  if (i === -1 || j === -1) return j === -1 ? [] : [b];
  return keys.slice(Math.min(i, j), Math.max(i, j) + 1);
}
