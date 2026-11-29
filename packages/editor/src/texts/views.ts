import { type HypertextBlock, type HypertextUserIcon, iconSubject, LANGUAGES } from '@open-northland/data';
import {
  type Group,
  type Page,
  type PageBlock,
  type PageView,
  type SubMapId,
  viewIcon,
} from '@open-northland/data/map-format';
import type { MapContent } from '../model/index.js';
import { type BlockAt, changedAt, inserted, type Relay, relaid } from './blocks.js';
import { type TextEdit, textStep } from './edit.js';
import { type ConvertedPage, withPage } from './pages.js';
import { BRIEFING_PARTS } from './records.js';

/** The one icon of a converted page's row of views, which the editor changes as a view of its own;
 *  null for any other block and for a row of several, which it moves and removes whole. */
export function soleIcon(block: HypertextBlock | undefined): HypertextUserIcon | null {
  return block?.kind === 'icons' && block.icons.length === 1 ? (block.icons[0] ?? null) : null;
}

const sameIcon = (a: HypertextUserIcon, b: HypertextUserIcon): boolean => a.every((n, at) => n === b[at]);

const sameView = (a: PageView, b: PageView): boolean =>
  a.kind === 'node'
    ? b.kind === 'node' && a.hx === b.hx && a.hy === b.hy
    : b.kind !== 'node' && a.kind === b.kind && a.group === b.group;

/**
 * The map with view `shows` in the view at `where`, or with a new view of it before the block at
 * `where` for `adds`. A converted page holds a view as the original pages do, a centred row of one user
 * icon, a person's by his group's number. `'severalViews'` where another language laid out alike holds
 * a row of several views in its place, which the editor does not change. Null without the page or such
 * a view, and on a converted page for a group that is no people group of its scope.
 */
export function setBlockView(
  map: MapContent,
  where: BlockAt,
  shows: PageView,
  adds: boolean,
): TextEdit | 'severalViews' | null {
  const scope = where.subMap === null ? map.main : map.subMaps.get(where.subMap);
  const icon = scope === undefined ? null : viewIcon(shows, scope.script.groups);
  const made: PageBlock = { kind: 'view', shows };
  let several = false;
  const relay: Relay = adds
    ? {
        layout: (layout) => inserted<PageBlock>(layout, where.at, made),
        converted: (blocks) =>
          icon === null
            ? null
            : inserted<HypertextBlock>(blocks, where.at, { kind: 'icons', icons: [icon], align: 'center' }),
      }
    : {
        layout: (layout) => {
          const held = layout[where.at];
          if (held?.kind !== 'view') return null;
          return changedAt(layout, where.at, () => (sameView(held.shows, shows) ? held : made));
        },
        converted: (blocks) => {
          const held = blocks[where.at];
          const was = soleIcon(held);
          several ||= held?.kind === 'icons' && was === null;
          if (icon === null || was === null || held?.kind !== 'icons') return null;
          return changedAt(blocks, where.at, () => (sameIcon(was, icon) ? held : { ...held, icons: [icon] }));
        },
      };
  return relaid(map, where, 'pageView', relay) ?? (several ? 'severalViews' : null);
}

/** What deleting a people group takes off the briefing of its scope: how many views go, and the edit. */
export interface GroupViews {
  readonly count: number;
  readonly edit: TextEdit;
}

/**
 * What deleting group `group` of the main map or sub-map `subMap` takes off its briefing: every view of
 * a person of it, an editor page's by the group and a converted page's user icon by its number, unless
 * another people group of the scope keeps that number. A converted page's view counts once however many
 * languages hold it. Null where no view shows the group.
 */
export function groupViewsGone(map: MapContent, subMap: SubMapId | null, group: Group): GroupViews | null {
  const scope = subMap === null ? map.main : map.subMaps.get(subMap);
  if (scope === undefined || group.kind !== 'people') return null;
  const { briefing, script } = scope;
  const numberKept = script.groups.some(
    (each) => each.id !== group.id && each.kind === 'people' && each.number === group.number,
  );
  const showsGroup = (icon: HypertextUserIcon): boolean => {
    const subject = iconSubject(icon);
    return !numberKept && subject !== null && subject.kind !== 'node' && subject.id === group.number;
  };
  let count = 0;
  let next = briefing;
  for (const page of briefing.pages) {
    const without = 'layout' in page ? layoutWithout(page, group) : convertedWithout(page, showsGroup);
    if (without === null) continue;
    count += without.count;
    next = withPage(next, page.id, without.page);
  }
  if (count === 0) return null;
  const swap = { document: 'briefing', subMap, base: briefing, next, parts: BRIEFING_PARTS } as const;
  return { count, edit: { step: textStep('removeBlock'), subMap, swaps: [swap], clipped: false } };
}

type LayoutPage = Extract<Page, { readonly layout: unknown }>;

function layoutWithout(page: LayoutPage, group: Group): { count: number; page: Page } | null {
  const layout = page.layout.filter(
    (block) => block.kind !== 'view' || block.shows.kind === 'node' || block.shows.group !== group.id,
  );
  const count = page.layout.length - layout.length;
  return count === 0 ? null : { count, page: { ...page, layout } };
}

function convertedWithout(
  page: ConvertedPage,
  shows: (icon: HypertextUserIcon) => boolean,
): { count: number; page: Page } | null {
  const converted: ConvertedPage['converted'] = { ...page.converted };
  let most = 0;
  for (const language of LANGUAGES) {
    const blocks = page.converted[language];
    if (blocks === undefined) continue;
    let gone = 0;
    const kept = blocks.flatMap((block): HypertextBlock[] => {
      if (block.kind !== 'icons') return [block];
      const icons = block.icons.filter((icon) => !shows(icon));
      gone += block.icons.length - icons.length;
      if (icons.length === block.icons.length) return [block];
      return icons.length === 0 ? [] : [{ ...block, icons }];
    });
    if (gone === 0) continue;
    converted[language] = kept;
    most = Math.max(most, gone);
  }
  return most === 0 ? null : { count: most, page: { ...page, converted } };
}
