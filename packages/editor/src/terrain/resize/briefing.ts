import { callbackView, mapHoldsNode } from '@open-northland/data';
import type { BriefingDocument } from '@open-northland/data/map-format';
import type { CellSize, NodeShift, ResizeFrame } from '../../model/index.js';

type Page = BriefingDocument['pages'][number];
type ConvertedPage = Extract<Page, { readonly converted: unknown }>;
type Blocks = NonNullable<ConvertedPage['converted'][keyof ConvertedPage['converted']]>;

/** A briefing moved with its map, and what it counts of the pages' views onto a node: those the frame
 *  cuts off, which go, and those the old map did not hold, which move on with it. */
export interface MovedBriefing {
  readonly briefing: BriefingDocument;
  readonly cut: number;
  readonly strays: number;
}

/**
 * `briefing` moved by `frame` as its map moves, a map of `from` cells before: every view a page centres
 * on a node (`callbackView`) at its new node. A view onto a node the frame cuts off goes, so its page no
 * longer moves the view; one onto a node the old map did not hold moves on wherever it lands. A page
 * without such a view stays the same object, and so does a briefing without any.
 */
export function movedBriefing(
  briefing: BriefingDocument,
  from: CellSize,
  frame: ResizeFrame,
  shift: NodeShift,
): MovedBriefing {
  let cut = 0;
  let strays = 0;
  const movedBlocks = (blocks: Blocks): Blocks | null => {
    let changed = false;
    const next = blocks.flatMap((block): Blocks => {
      const view = block.kind === 'callback' ? callbackView(block.args) : null;
      if (block.kind !== 'callback' || view?.kind !== 'node') return [block];
      const at = shift(view.hx, view.hy);
      if (!mapHoldsNode(from, view.hx, view.hy)) strays++;
      else if (!mapHoldsNode(frame, at.hx, at.hy)) {
        cut++;
        changed = true;
        return [];
      }
      if (at.hx === view.hx && at.hy === view.hy) return [block];
      changed = true;
      return [{ ...block, args: [block.args[0], at.hx, at.hy] }];
    });
    return changed ? next : null;
  };
  let changed = false;
  const pages = briefing.pages.map((page): Page => {
    if (!('converted' in page)) return page;
    const converted: ConvertedPage['converted'] = { ...page.converted };
    let moved = false;
    for (const language of Object.keys(page.converted) as (keyof ConvertedPage['converted'])[]) {
      const blocks = page.converted[language];
      const next = blocks === undefined ? null : movedBlocks(blocks);
      if (next === null) continue;
      converted[language] = next;
      moved = true;
    }
    if (!moved) return page;
    changed = true;
    return { ...page, converted };
  });
  return { briefing: changed ? { ...briefing, pages } : briefing, cut, strays };
}
