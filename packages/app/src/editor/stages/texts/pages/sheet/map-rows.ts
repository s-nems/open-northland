import type { MapNode, SubMapId } from '@open-northland/data';
import { scopeOf } from '@open-northland/editor/model';
import { isFigure } from '@open-northland/editor/objects';
import type { MoveTarget } from '@open-northland/editor/texts';
import {
  type BookBlock,
  type Group,
  type GroupId,
  idNumber,
  type PageView,
  viewIcon,
} from '@open-northland/map-format';
import { viewSize } from '../../../../../hud/dom/mission-book/markup.js';
import { VIEW_BITMAPS } from '../../../../../hud/dom/mission-book/user-icons.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { SheetObject, SheetRowsDeps } from './rows.js';

/** What a view of the sheet shows: the map round a node, or round a person of a people group or that
 *  person alone on a portrait, with the number the game knows the group by, null for a group the scope
 *  lacks. */
export type ViewShows =
  | { readonly kind: 'node'; readonly hx: number; readonly hy: number }
  | { readonly kind: 'person' | 'portrait'; readonly group: GroupId; readonly number: number | null };

/** A people group a view may show, as the sheet names it. */
export interface ViewGroupChoice {
  readonly id: GroupId;
  readonly name: string;
}

/** The things of a scope a move of the game's view may go to, by the groups that hold them. */
export type MoveGroup = 'human' | 'vehicle' | 'house';
const MOVE_GROUP_KINDS: Readonly<Record<MoveGroup, Group['kind']>> = {
  human: 'people',
  vehicle: 'vehicles',
  house: 'buildings',
};
const MOVE_GROUPS = Object.keys(MOVE_GROUP_KINDS) as MoveGroup[];

/** Where a move of the sheet takes the game's view: a node, or the things of a group of the scope,
 *  `group` null for one the scope lacks. */
export type MoveShows =
  | { readonly kind: 'node'; readonly hx: number; readonly hy: number }
  | { readonly kind: MoveGroup; readonly group: GroupId | null };

/** A group a move may go to, as the sheet names it, with the number the game knows it by. */
export interface MoveGroupChoice extends ViewGroupChoice {
  readonly number: number;
}

/** The people groups of scope `subMap`, which a view of a person picks from. */
function peopleGroups(deps: SheetRowsDeps, subMap: SubMapId | null): readonly Group[] {
  return scopeOf(deps.model, subMap).script.groups.filter((group) => group.kind === 'people');
}

/** A page's view as the sheet shows it, a person's group with the number the game knows it by. */
export function viewShows(deps: SheetRowsDeps, subMap: SubMapId | null, view: PageView): ViewShows {
  if (view.kind === 'node') return view;
  const group = peopleGroups(deps, subMap).find((each) => each.id === view.group);
  return { kind: view.kind, group: view.group, number: group === undefined ? null : idNumber(group.id) };
}

/** The map view of the sheet that shows `shows` in scope `subMap`, or waits for it for null. */
export function viewObject(
  deps: SheetRowsDeps,
  subMap: SubMapId | null,
  shows: ViewShows | null,
): Extract<SheetObject, { kind: 'view' }> {
  const { marks, sheet } = deps.words.pages;
  const groups = peopleGroups(deps, subMap);
  const card = shows?.kind === 'portrait';
  const box = { ...viewSize(card ? VIEW_BITMAPS.card : VIEW_BITMAPS.map, card, 1), card };
  const named = (each: Extract<ViewShows, { kind: 'person' | 'portrait' }>): string => {
    const group = groups.find((one) => one.id === each.group);
    return group === undefined
      ? formatMessage(sheet.view.missing, { number: each.number ?? '?' })
      : deps.groupName(group);
  };
  const person = (group: GroupId): readonly MapNode[] => {
    const first = scopeOf(deps.model, subMap).script.units.find(
      (unit) => isFigure(unit) && unit.group === group,
    );
    return first === undefined ? [] : [{ hx: first.hx, hy: first.hy }];
  };
  return {
    kind: 'view',
    shows,
    label:
      shows === null
        ? sheet.kinds.view
        : shows.kind === 'node'
          ? formatMessage(marks.viewNode, { x: shows.hx, y: shows.hy })
          : formatMessage(shows.kind === 'person' ? marks.viewPerson : marks.viewPortrait, {
              id: named(shows),
            }),
    box,
    nodes:
      shows === null ? [] : shows.kind === 'node' ? [{ hx: shows.hx, hy: shows.hy }] : person(shows.group),
    groups: groups.map((group) => ({ id: group.id, name: deps.groupName(group) })),
  };
}

/** The move of the sheet to `target` in scope `subMap`, or one waiting for where it goes for null. */
export function moveObject(
  deps: SheetRowsDeps,
  subMap: SubMapId | null,
  target: MoveTarget | null,
): Extract<SheetObject, { kind: 'move' }> {
  const { marks, sheet } = deps.words.pages;
  const { script } = scopeOf(deps.model, subMap);
  const groupsOf = (kind: MoveGroup): readonly Group[] =>
    script.groups.filter((group) => group.kind === MOVE_GROUP_KINDS[kind]);
  const choices = (kind: MoveGroup): readonly MoveGroupChoice[] =>
    groupsOf(kind).map((group) => ({
      id: group.id,
      name: deps.groupName(group),
      number: idNumber(group.id),
    }));
  const groups = { human: choices('human'), vehicle: choices('vehicle'), house: choices('house') };
  const moving = (shows: MoveShows | null, label: string, nodes: readonly MapNode[]) =>
    ({
      kind: 'move',
      shows,
      label,
      explain: shows === null ? '' : sheet.move.explain[shows.kind],
      nodes,
      groups,
    }) as const;
  if (target === null) return moving(null, sheet.kinds.move, []);
  if (target.kind === 'node')
    return moving(target, formatMessage(marks.moveNode, { x: target.hx, y: target.hy }), [
      { hx: target.hx, hy: target.hy },
    ]);
  const group = script.groups.find((each) => each.id === target.group);
  const kind = MOVE_GROUPS.find((each) => MOVE_GROUP_KINDS[each] === group?.kind) ?? 'human';
  const things =
    group === undefined ? [] : script.units.filter((unit) => 'group' in unit && unit.group === group.id);
  const name =
    group === undefined ? formatMessage(sheet.view.missing, { number: '?' }) : deps.groupName(group);
  return moving(
    { kind, group: group?.id ?? null },
    formatMessage(marks.moveGroup[kind], { id: name }),
    things.map((unit) => ({ hx: unit.hx, hy: unit.hy })),
  );
}

/** The block the book reads an editor page's view as: a row of its one user icon; null for one it
 *  draws nothing for. */
export function viewBlock(view: PageView, groups: readonly Group[]): BookBlock | null {
  const icon = viewIcon(view, groups);
  return icon === null ? null : { kind: 'icons', icons: [icon], align: 'center' };
}
