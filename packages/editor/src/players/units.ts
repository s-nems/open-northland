import {
  GOAL_FIELDS,
  type GroupId,
  type RuleId,
  type ScriptDocument,
  type Seat,
  storedIn,
  type UnitId,
} from '@open-northland/data/map-format';
import { freeId, type IdRefusal } from '../model/index.js';
import { relinked, storedLinks } from '../objects/links.js';
import {
  type PlacedShape,
  placeShapes,
  type StandingUnit,
  type StartGround,
  type StartNode,
} from './placing.js';
import type { HeadquartersTest } from './starts.js';

type Unit = ScriptDocument['units'][number];
type Person = Extract<Unit, { kind: 'person' }>;
type Group = ScriptDocument['groups'][number];

/** A unit as the script holds it but for its id and node, each kind's own fields kept. */
export type NewUnit = Unit extends infer Each
  ? Each extends Unit
    ? Omit<Each, 'id' | 'hx' | 'hy'>
    : never
  : never;

/** A unit to add and the node it should stand on, or as near it as the ground lets it. */
export interface WantedUnit {
  readonly unit: NewUnit;
  readonly at: StartNode;
}

/** Why an edit of a start changed nothing: the units' ids ran out, a unit found no node to stand on, a
 *  unit of the map stands where the start must, or a moved unit would leave the map. */
export type StartRefusal = IdRefusal | 'noRoom' | 'taken' | 'edge';

/** A start's edit: the script it makes and the units it put on a node they did not hold, or why not,
 *  with the unit in the way of a start that must stand where it was put. */
export type StartChange =
  | { readonly script: ScriptDocument; readonly placed: readonly Unit[] }
  | { readonly refused: StartRefusal; readonly by?: Unit };

/** The units of `units` as the placement takes those that stand: those of `start`, the start being
 *  edited, it may push aside; any other in the way refuses the edit. */
export function standingOf(
  units: readonly Unit[],
  ground: StartGround,
  start: ReadonlySet<string>,
): StandingUnit[] {
  return units.map((unit) => ({
    shape: shapeOf(unit, ground, unit),
    at: unit,
    pushable: start.has(unit.id),
  }));
}

/** How a start's edit places its units: the first on its own node or none, and the ids of the start's
 *  units the new ones may push aside. */
export interface PlaceOptions {
  readonly exactFirst?: boolean;
  readonly start?: ReadonlySet<string>;
}

/** `units` with each of `standing` that `pushed` names on its new node, and the units that moved. */
export function withPushed(
  units: readonly Unit[],
  standing: readonly Unit[],
  pushed: ReadonlyMap<number, StartNode>,
): { readonly units: Unit[]; readonly moved: Unit[] } {
  const moves = new Map<Unit, StartNode>();
  for (const [at, node] of pushed) {
    const unit = standing[at];
    if (unit !== undefined) moves.set(unit, node);
  }
  const moved: Unit[] = [];
  const next = units.map((unit) => {
    const node = moves.get(unit);
    if (node === undefined) return unit;
    const shifted = { ...unit, hx: node.hx, hy: node.hy };
    moved.push(shifted);
    return shifted;
  });
  return { units: next, moved };
}

/** The refusal of a placement that found no node, naming the unit in the way of `standing`. */
export function placementRefusal(
  refusal: { readonly blocker: number | null },
  standing: readonly Unit[],
): { readonly refused: 'noRoom' | 'taken'; readonly by?: Unit } {
  const by = refusal.blocker === null ? undefined : standing[refusal.blocker];
  return by === undefined ? { refused: 'noRoom' } : { refused: 'taken', by };
}

/** What `unit` asks of the ground; a vehicle sails where it stands on water. */
export function shapeOf(unit: Unit | NewUnit, ground: StartGround, at: StartNode): PlacedShape {
  switch (unit.kind) {
    case 'building':
      return { kind: 'building', house: unit.house, level: unit.level };
    case 'vehicle':
      return { kind: 'vehicle', sails: ground.water(at.hx, at.hy) };
    default:
      return { kind: unit.kind };
  }
}

/** The group `unit` belongs to; a signpost belongs to none. */
export const groupOf = (unit: Unit): GroupId | undefined =>
  unit.kind === 'signpost' ? undefined : unit.group;

/** The units a line of the script names: in a family link, as a person's home or workplace, or as the
 *  vehicle a person crews. */
export function namedUnits(script: ScriptDocument): Set<string> {
  const named = new Set<string>();
  for (const link of script.families) {
    if (link.kind === 'couple') named.add(link.woman).add(link.man);
    else named.add(link.child).add(link.mother);
  }
  for (const unit of script.units) {
    if (unit.kind !== 'person') continue;
    for (const { building } of storedLinks(unit)) named.add(building);
    if (unit.crews !== undefined) named.add(unit.crews.vehicle);
  }
  return named;
}

/** The values a group field holds in place of a group: a line with one counts whatever group a unit
 *  is in. */
const NO_GROUP_FORMS: ReadonlySet<unknown> = new Set(['untagged', 'none']);
/** A condition's seat field. */
const SEAT_FIELD = 'seat';

/**
 * The rules with a condition that counts or finds the units of `seat` no group holds: a group field set
 * to `untagged` or `none` on a line for that seat or for no player at all. A start's units are such
 * units, so a start's edit changes what those rules count.
 */
export function untaggedCounters(script: ScriptDocument, seat: Unit['seat']): RuleId[] {
  return script.folders.flatMap((folder) =>
    folder.rules
      .filter((rule) =>
        rule.conditions.some((line) => {
          const fields = GOAL_FIELDS[line.kind];
          if (!fields.some((field) => NO_GROUP_FORMS.has(storedIn(line, field)))) return false;
          if (!fields.some((field) => field.name === SEAT_FIELD)) return true;
          return storedIn(line, SEAT_FIELD) === seat;
        }),
      )
      .map((rule) => rule.id),
  );
}

/** What taking the units of `ids` off the map takes with them, which the author is told before: the
 *  groups left without a member, and the lines that name them (family links, homes, workplaces, crews). */
export function removalEffects(
  script: ScriptDocument,
  ids: ReadonlySet<string>,
): { readonly emptied: readonly Group[]; readonly links: number } {
  const members = new Map<string, number>();
  for (const unit of script.units) {
    const group = groupOf(unit);
    if (group !== undefined && !ids.has(unit.id)) members.set(group, (members.get(group) ?? 0) + 1);
  }
  const held = new Set(
    script.units.flatMap((unit) => {
      const group = groupOf(unit);
      return ids.has(unit.id) && group !== undefined ? [group] : [];
    }),
  );
  const emptied = script.groups.filter((group) => held.has(group.id) && !members.has(group.id));
  let links = script.families.filter((link) =>
    link.kind === 'couple'
      ? ids.has(link.woman) || ids.has(link.man)
      : ids.has(link.child) || ids.has(link.mother),
  ).length;
  for (const unit of script.units) {
    if (unit.kind !== 'person' || ids.has(unit.id)) continue;
    links += storedLinks(unit).filter(({ building }) => ids.has(building)).length;
    if (unit.crews !== undefined && ids.has(unit.crews.vehicle)) links += 1;
  }
  return { emptied, links };
}

/** A seat a removal leaves without a headquarters, so without a start. */
export interface LostStart {
  readonly seat: Seat;
  /** How many goods the stores of its removed headquarters hold. */
  readonly goods: number;
}

/** The seats, in seat order, whose every headquarters is among `ids`, each with the goods those hold. */
export function startsLost(
  script: ScriptDocument,
  ids: ReadonlySet<string>,
  isHeadquarters: HeadquartersTest,
): readonly LostStart[] {
  const removed = new Map<Seat, number>();
  const kept = new Set<Seat>();
  for (const unit of script.units) {
    if (unit.kind !== 'building' || !isHeadquarters(unit.house, unit.level)) {
      continue;
    }
    if (!ids.has(unit.id)) kept.add(unit.seat);
    else {
      const goods = (unit.stock ?? []).reduce((sum, row) => sum + row.amount, 0);
      removed.set(unit.seat, (removed.get(unit.seat) ?? 0) + goods);
    }
  }
  return [...removed]
    .filter(([seat]) => !kept.has(seat))
    .sort(([a], [b]) => a - b)
    .map(([seat, goods]) => ({ seat, goods }));
}

/**
 * `script` without the units of `ids`, and without what names them: the family links, a person's home
 * or workplace and the vehicle a person crews.
 */
export function withoutUnits(script: ScriptDocument, ids: ReadonlySet<string>): ScriptDocument {
  if (!script.units.some((unit) => ids.has(unit.id))) return script;
  const units = script.units.flatMap((unit): Unit[] => {
    if (ids.has(unit.id)) return [];
    if (unit.kind !== 'person') return [unit];
    const linksGone = storedLinks(unit).some(({ building }) => ids.has(building));
    const crewsGone = unit.crews !== undefined && ids.has(unit.crews.vehicle);
    if (!linksGone && !crewsGone) return [unit];
    const { crews, ...rest } = relinked(unit, (building) => (ids.has(building) ? undefined : building));
    const kept: Person = { ...rest };
    if (crews !== undefined && !crewsGone) kept.crews = crews;
    return [kept];
  });
  const families = script.families.filter((link) =>
    link.kind === 'couple'
      ? !ids.has(link.woman) && !ids.has(link.man)
      : !ids.has(link.child) && !ids.has(link.mother),
  );
  return { ...script, units, families };
}

/** The groups of buildings with trade offers that hold a building of `ids` and none besides. */
export function tradedGroupsLeft(script: ScriptDocument, ids: ReadonlySet<string>): ReadonlySet<string> {
  const left = new Set<string>();
  const kept = new Set<string>();
  for (const unit of script.units) {
    if (unit.kind !== 'building' || unit.group === undefined) continue;
    (ids.has(unit.id) ? left : kept).add(unit.group);
  }
  const traded = script.groups.filter(
    (group) =>
      group.kind === 'buildings' &&
      (group.trades?.length ?? 0) > 0 &&
      left.has(group.id) &&
      !kept.has(group.id),
  );
  return new Set(traded.map((group) => group.id));
}

/**
 * `script` without the units of `ids` and what names them, as {@link withoutUnits} takes them, and
 * without the trade offers of the groups of buildings they leave without a building: the game trades
 * only at a building. The groups stay, since rules may name them.
 */
export function withoutUnitsAndTrades(script: ScriptDocument, ids: ReadonlySet<string>): ScriptDocument {
  const traded = tradedGroupsLeft(script, ids);
  const kept = withoutUnits(script, ids);
  if (traded.size === 0) return kept;
  const groups = kept.groups.map((group): Group => {
    if (group.kind !== 'buildings' || !traded.has(group.id)) return group;
    const { trades: _, ...rest } = group;
    return rest;
  });
  return { ...kept, groups };
}

/**
 * `script` without the units of `removed` and with `added` standing on their nodes or the nearest the
 * ground and every unit of the map that stays let them, each under a new id; with `exactFirst` the first
 * stands on its own node or the edit is refused, naming the unit in its way. A unit of the `start` being
 * edited that a new building covers moves aside; any other refuses the edit, named. Refused when the ids
 * run out or a unit finds no node.
 */
export function replaceUnits(
  script: ScriptDocument,
  removed: ReadonlySet<string>,
  added: readonly WantedUnit[],
  ground: StartGround,
  { exactFirst = false, start = new Set() }: PlaceOptions = {},
): StartChange {
  const standing = script.units.filter((unit) => !removed.has(unit.id));
  const placing = placeShapes(
    ground,
    added.map(({ unit, at }) => ({ shape: shapeOf(unit, ground, at), at })),
    standingOf(standing, ground, start),
    exactFirst,
  );
  if ('unplaced' in placing) return placementRefusal(placing, standing);
  const kept = withoutUnits(script, removed);
  const shoved = withPushed(kept.units, standing, placing.pushed);
  const placed: Unit[] = [];
  let last: UnitId | null = null;
  for (const [at, node] of placing.nodes.entries()) {
    const wanted = added[at];
    if (wanted === undefined) continue;
    last = freeId('u', last === null ? kept.units.map((each) => each.id) : [last]);
    if (last === null) return { refused: 'noFreeId' };
    placed.push(placedUnit(wanted.unit, last, node));
  }
  return { script: { ...kept, units: [...shoved.units, ...placed] }, placed: [...shoved.moved, ...placed] };
}

function placedUnit(unit: NewUnit, id: UnitId, { hx, hy }: StartNode): Unit {
  return { ...unit, id, hx, hy };
}
