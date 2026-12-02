import type { SubMapId } from '@open-northland/data';
import { LANGUAGES } from '@open-northland/data';
import type {
  ConvertedBlock,
  ConvertedView,
  Group,
  Page,
  PageBlock,
  PageView,
} from '@open-northland/data/map-format';
import type { MapContent } from '../model/index.js';
import { type BlockAt, changedAt, inserted, type Relay, relaid } from './blocks.js';
import { type TextEdit, textStep } from './edit.js';
import { type ConvertedPage, withPage } from './pages.js';
import { BRIEFING_PARTS } from './records.js';

/** The one view of a converted page's row of views, which the editor changes as a view of its own;
 *  null for any other block and for a row of several, which it moves and removes whole. */
export function soleView(block: ConvertedBlock | undefined): ConvertedView | null {
  return block?.kind === 'views' && block.views.length === 1 ? (block.views[0] ?? null) : null;
}

const sameView = (a: ConvertedView, b: ConvertedView): boolean =>
  a.kind === 'node'
    ? b.kind === 'node' && a.hx === b.hx && a.hy === b.hy
    : a.kind === 'empty'
      ? b.kind === 'empty'
      : b.kind === a.kind && a.group === b.group;

/** Whether `view` shows a person of group `group`. */
const showsGroup = (view: ConvertedView, group: Group): boolean =>
  (view.kind === 'person' || view.kind === 'portrait') && view.group === group.id;

/**
 * The map with view `shows` in the view at `where`, or with a new view of it before the block at
 * `where` for `adds`. A converted page holds a view in a centred row of one view. `'severalViews'`
 * where another language laid out alike holds a row of several views in its place, which the editor
 * does not change. Null without the page or such a view, and for a group that is no people group of
 * its scope.
 */
export function setBlockView(
  map: MapContent,
  where: BlockAt,
  shows: PageView,
  adds: boolean,
): TextEdit | 'severalViews' | null {
  const scope = where.subMap === null ? map.main : map.subMaps.get(where.subMap);
  const known =
    shows.kind === 'node' ||
    scope?.script.groups.some((group) => group.id === shows.group && group.kind === 'people') === true;
  if (!known) return null;
  const made: PageBlock = { kind: 'view', shows };
  let several = false;
  const relay: Relay = adds
    ? {
        layout: (layout) => inserted<PageBlock>(layout, where.at, made),
        converted: (blocks) =>
          inserted<ConvertedBlock>(blocks, where.at, { kind: 'views', views: [shows], align: 'center' }),
      }
    : {
        layout: (layout) => {
          const held = layout[where.at];
          if (held?.kind !== 'view') return null;
          return changedAt(layout, where.at, () => (sameView(held.shows, shows) ? held : made));
        },
        converted: (blocks) => {
          const held = blocks[where.at];
          const was = soleView(held);
          several ||= held?.kind === 'views' && was === null;
          if (was === null || held?.kind !== 'views') return null;
          return changedAt(blocks, where.at, () =>
            sameView(was, shows) ? held : { ...held, views: [shows] },
          );
        },
      };
  return relaid(map, where, 'pageView', relay) ?? (several ? 'severalViews' : null);
}

/** What deleting a group takes off the briefing of its scope: how many views of its people and moves
 *  of the game's view to it go, and the edit. */
interface GroupViews {
  readonly views: number;
  readonly moves: number;
  readonly edit: TextEdit;
}

/**
 * What deleting group `group` of the main map or sub-map `subMap` takes off its briefing: every view of
 * a person of it and every move of the game's view to it. A converted page's view or move counts once
 * however many languages hold it. Null where none names the group.
 */
export function groupViewsGone(map: MapContent, subMap: SubMapId | null, group: Group): GroupViews | null {
  const scope = subMap === null ? map.main : map.subMaps.get(subMap);
  if (scope === undefined) return null;
  const { briefing } = scope;
  let views = 0;
  let moves = 0;
  let next = briefing;
  for (const page of briefing.pages) {
    const without = 'layout' in page ? layoutWithout(page, group) : convertedWithout(page, group);
    if (without === null) continue;
    views += without.views;
    moves += without.moves;
    next = withPage(next, page.id, without.page);
  }
  if (views + moves === 0) return null;
  const swap = { document: 'briefing', subMap, base: briefing, next, parts: BRIEFING_PARTS } as const;
  return { views, moves, edit: { step: textStep('removeBlock'), subMap, swaps: [swap], clipped: false } };
}

type LayoutPage = Extract<Page, { readonly layout: unknown }>;
type Without = { readonly views: number; readonly moves: number; readonly page: Page };

function layoutWithout(page: LayoutPage, group: Group): Without | null {
  const layout = page.layout.filter((block) => block.kind !== 'view' || !showsGroup(block.shows, group));
  const views = page.layout.length - layout.length;
  return views === 0 ? null : { views, moves: 0, page: { ...page, layout } };
}

function convertedWithout(page: ConvertedPage, group: Group): Without | null {
  const converted: ConvertedPage['converted'] = { ...page.converted };
  let views = 0;
  let moves = 0;
  for (const language of LANGUAGES) {
    const blocks = page.converted[language];
    if (blocks === undefined) continue;
    let viewsGone = 0;
    let movesGone = 0;
    const kept = blocks.flatMap((block): ConvertedBlock[] => {
      if (block.kind === 'lookAtGroup' && block.group === group.id) {
        movesGone += 1;
        return [];
      }
      if (block.kind !== 'views') return [block];
      const left = block.views.filter((view) => !showsGroup(view, group));
      viewsGone += block.views.length - left.length;
      if (left.length === block.views.length) return [block];
      return left.length === 0 ? [] : [{ ...block, views: left }];
    });
    if (viewsGone + movesGone === 0) continue;
    converted[language] = kept;
    views = Math.max(views, viewsGone);
    moves = Math.max(moves, movesGone);
  }
  return views + moves === 0 ? null : { views, moves, page: { ...page, converted } };
}
