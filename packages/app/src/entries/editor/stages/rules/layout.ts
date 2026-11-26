import type { Folder, FolderId, RuleId } from '@open-northland/data/map-format';

/** A line of the rule list: a folder's heading, or a rule. */
export type ListItem =
  | {
      readonly kind: 'folder';
      readonly folder: FolderId;
      /** Its place among the script's folders, from 0. */
      readonly at: number;
      /** Its rules the list shows, and all of its rules. */
      readonly shown: number;
      readonly total: number;
      readonly open: boolean;
    }
  | { readonly kind: 'rule'; readonly rule: RuleId; readonly folder: FolderId };

/** The heights of the rule list's two kinds of line, in design px. */
export interface ItemHeights {
  readonly folder: number;
  readonly rule: number;
}

/** A virtual list's lines with the top of each, in design px from the top of the list. */
export interface ListLayout<Item = ListItem> {
  readonly items: readonly Item[];
  readonly tops: readonly number[];
  /** Per line, the line of the heading it stands under. */
  readonly headings: readonly number[];
  /** Per heading line, the next heading's line; the count of lines after the last. */
  readonly nextHeading: ReadonlyMap<number, number>;
  readonly height: number;
}

/**
 * The lines of the list (UI.md "Rule list"): every folder in run order with the rules `shown` keeps.
 * While the list is filtered a folder without a match is left out and every other one is open;
 * otherwise a folder shows its rules while `open` says so.
 */
export function listItems(
  folders: readonly Folder[],
  shown: (rule: RuleId) => boolean,
  open: (folder: FolderId) => boolean,
  filtering: boolean,
): ListItem[] {
  const items: ListItem[] = [];
  for (const [at, folder] of folders.entries()) {
    const rules = folder.rules.filter((rule) => shown(rule.id));
    if (filtering && rules.length === 0) continue;
    const unfolded = filtering || open(folder.id);
    items.push({
      kind: 'folder',
      folder: folder.id,
      at,
      shown: rules.length,
      total: folder.rules.length,
      open: unfolded,
    });
    if (unfolded) for (const rule of rules) items.push({ kind: 'rule', rule: rule.id, folder: folder.id });
  }
  return items;
}

/** Lays out `items`, each as tall as `heightOf` says; a line `isHeading` picks heads the lines under it. */
export function layOut<Item>(
  items: readonly Item[],
  heightOf: (item: Item) => number,
  isHeading: (item: Item) => boolean,
): ListLayout<Item> {
  const tops: number[] = [];
  const headings: number[] = [];
  const nextHeading = new Map<number, number>();
  let height = 0;
  let heading = -1;
  for (const [at, item] of items.entries()) {
    tops.push(height);
    height += heightOf(item);
    if (isHeading(item)) {
      if (heading >= 0) nextHeading.set(heading, at);
      heading = at;
    }
    headings.push(heading);
  }
  if (heading >= 0) nextHeading.set(heading, items.length);
  return { items, tops, headings, nextHeading, height };
}

/** The first line whose top is past `y`; the count of lines when none is. */
function firstBelow(tops: readonly number[], y: number): number {
  let low = 0;
  let high = tops.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((tops[middle] ?? 0) <= y) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** The lines `[from, to)` that reach into the view from `scrollTop` down `viewHeight`, with `margin`
 *  px drawn beyond each edge. */
export function itemsInView(
  { tops }: Pick<ListLayout<unknown>, 'tops'>,
  scrollTop: number,
  viewHeight: number,
  margin: number,
): { readonly from: number; readonly to: number } {
  const from = Math.max(0, firstBelow(tops, scrollTop - margin) - 1);
  const to = firstBelow(tops, scrollTop + viewHeight + margin);
  return { from, to };
}

/**
 * The heading that stays at the top of the view, `headingHeight` tall: the heading of the lines under
 * the view's top edge, and how far up the next heading pushes it (0 or less). Null while the view's
 * top is under no heading. It costs a search of the lines, however many a heading holds.
 */
export function stuckHeading(
  { tops, headings, nextHeading }: ListLayout<unknown>,
  scrollTop: number,
  headingHeight: number,
): { readonly item: number; readonly offset: number } | null {
  const at = headings[Math.max(0, firstBelow(tops, scrollTop) - 1)] ?? -1;
  if (at < 0) return null;
  const nextTop = tops[nextHeading.get(at) ?? tops.length];
  const offset = nextTop === undefined ? 0 : Math.min(0, nextTop - scrollTop - headingHeight);
  return { item: at, offset };
}

/** The line under height `y` of the list, the first for a `y` above it. */
export function lineAt({ tops }: Pick<ListLayout<unknown>, 'tops'>, y: number): number {
  return Math.max(0, firstBelow(tops, y) - 1);
}
