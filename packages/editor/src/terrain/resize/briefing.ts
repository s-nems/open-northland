import {
  callbackView,
  type HypertextUserIcon,
  iconSubject,
  mapHoldsNode,
  subjectIcon,
} from '@open-northland/data';
import type { BriefingDocument } from '@open-northland/data/map-format';
import type { CellSize, NodeShift, ResizeFrame } from '../../model/index.js';

type Page = BriefingDocument['pages'][number];
type ConvertedPage = Extract<Page, { readonly converted: unknown }>;
type Blocks = NonNullable<ConvertedPage['converted'][keyof ConvertedPage['converted']]>;
type Layout = Extract<Page, { readonly layout: unknown }>['layout'];
type Counts = { cut: number; strays: number; cutMapViews: number; strayMapViews: number };
const none = (): Counts => ({ cut: 0, strays: 0, cutMapViews: 0, strayMapViews: 0 });

/** A briefing moved with its map, and what it counts of the pages' moves of the view and their map
 *  views onto a node: those the frame cuts off, which go, and those the old map did not hold, which
 *  move on with it. A converted page's view counts once however many languages hold it. */
export interface MovedBriefing {
  readonly briefing: BriefingDocument;
  readonly cut: number;
  readonly strays: number;
  readonly cutMapViews: number;
  readonly strayMapViews: number;
}

/**
 * `briefing` moved by `frame` as its map moves, a map of `from` cells before: every move of the view a
 * page makes onto a node (`callbackView`) and every map view it shows round a node, an editor page's
 * view or a converted page's user icon, at its new node. One onto a node the frame cuts off goes, so its
 * page no longer moves the view there or shows that place; one onto a node the old map did not hold
 * moves on wherever it lands. A page without such a block stays the same object, and so does a briefing
 * without any.
 */
export function movedBriefing(
  briefing: BriefingDocument,
  from: CellSize,
  frame: ResizeFrame,
  shift: NodeShift,
): MovedBriefing {
  const counts = none();
  /** What the blocks read now count: a layout's, or one language's of a converted page. */
  let tally = counts;
  /** Node `(hx, hy)` moved, or null where the frame cuts it off; counts it under `kind`. */
  const moved = (hx: number, hy: number, kind: 'move' | 'map') => {
    const at = shift(hx, hy);
    const stray = !mapHoldsNode(from, hx, hy);
    const cut = !stray && !mapHoldsNode(frame, at.hx, at.hy);
    if (stray) tally[kind === 'move' ? 'strays' : 'strayMapViews']++;
    if (cut) tally[kind === 'move' ? 'cut' : 'cutMapViews']++;
    return cut ? null : at;
  };
  const movedIcon = (icon: HypertextUserIcon): HypertextUserIcon | null => {
    const subject = iconSubject(icon);
    if (subject?.kind !== 'node') return icon;
    const at = moved(subject.hx, subject.hy, 'map');
    return at === null
      ? null
      : at.hx === subject.hx && at.hy === subject.hy
        ? icon
        : subjectIcon({ kind: 'node', ...at });
  };
  const movedBlocks = (blocks: Blocks): Blocks | null => {
    let changed = false;
    const next = blocks.flatMap((block): Blocks => {
      if (block.kind === 'icons') {
        // Each icon is a list itself, so the icons are filtered rather than flattened.
        const icons = block.icons.map(movedIcon).filter((icon) => icon !== null);
        if (icons.length === block.icons.length && icons.every((icon, at) => icon === block.icons[at]))
          return [block];
        changed = true;
        return icons.length === 0 ? [] : [{ ...block, icons }];
      }
      const view = block.kind === 'callback' ? callbackView(block.args) : null;
      if (block.kind !== 'callback' || view?.kind !== 'node') return [block];
      const at = moved(view.hx, view.hy, 'move');
      if (at !== null && at.hx === view.hx && at.hy === view.hy) return [block];
      changed = true;
      return at === null ? [] : [{ ...block, args: [block.args[0], at.hx, at.hy] }];
    });
    return changed ? next : null;
  };
  const movedLayout = (layout: Layout): Layout | null => {
    let changed = false;
    const next = layout.flatMap((block): Layout => {
      if (block.kind !== 'view' || block.shows.kind !== 'node') return [block];
      const { hx, hy } = block.shows;
      const at = moved(hx, hy, 'map');
      if (at !== null && at.hx === hx && at.hy === hy) return [block];
      changed = true;
      return at === null ? [] : [{ kind: 'view', shows: { kind: 'node', ...at } }];
    });
    return changed ? next : null;
  };
  let changed = false;
  const pages = briefing.pages.map((page): Page => {
    if ('layout' in page) {
      const layout = movedLayout(page.layout);
      if (layout === null) return page;
      changed = true;
      return { ...page, layout };
    }
    const converted: ConvertedPage['converted'] = { ...page.converted };
    let movedAny = false;
    // Each language holds the page's views again: the page counts the most one language holds.
    const most = none();
    for (const language of Object.keys(page.converted) as (keyof ConvertedPage['converted'])[]) {
      const blocks = page.converted[language];
      tally = none();
      const next = blocks === undefined ? null : movedBlocks(blocks);
      for (const key of Object.keys(most) as (keyof Counts)[]) most[key] = Math.max(most[key], tally[key]);
      if (next === null) continue;
      converted[language] = next;
      movedAny = true;
    }
    tally = counts;
    for (const key of Object.keys(most) as (keyof Counts)[]) counts[key] += most[key];
    if (!movedAny) return page;
    changed = true;
    return { ...page, converted };
  });
  return { briefing: changed ? { ...briefing, pages } : briefing, ...counts };
}
