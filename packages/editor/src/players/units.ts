import type { MapNode } from '@open-northland/data';
import {
  GOAL_FIELDS,
  type RuleId,
  type ScriptDocument,
  storedIn,
  UNTAGGED_GROUPS,
  type UnitId,
} from '@open-northland/map-format';
import { freeId, type IdRefusal } from '../model/index.js';
import { houseOf } from '../objects/building-house.js';
import { storedLinks } from '../objects/links.js';
import { SEAT_FIELD } from '../rules/catalogue.js';
import { seatsHeld } from '../rules/script/seats.js';
import { type PlacedShape, placeShapes, type StandingUnit, type StartGround } from './placing.js';
import { withoutUnits } from './unit-removal.js';

type Unit = ScriptDocument['units'][number];

/** A unit as the script holds it but for its id and node, each kind's own fields kept. */
export type NewUnit = Unit extends infer Each
  ? Each extends Unit
    ? Omit<Each, 'id' | 'hx' | 'hy'>
    : never
  : never;

/** A unit to add and the node it should stand on, or as near it as the ground lets it. */
export interface WantedUnit {
  readonly unit: NewUnit;
  readonly at: MapNode;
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
interface PlaceOptions {
  readonly exactFirst?: boolean;
  readonly start?: ReadonlySet<string>;
}

/** `units` with each of `standing` that `pushed` names on its new node, and the units that moved. */
export function withPushed(
  units: readonly Unit[],
  standing: readonly Unit[],
  pushed: ReadonlyMap<number, MapNode>,
): { readonly units: Unit[]; readonly moved: Unit[] } {
  const moves = new Map<Unit, MapNode>();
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
export function shapeOf(unit: Unit | NewUnit, ground: StartGround, at: MapNode): PlacedShape {
  switch (unit.kind) {
    case 'building':
      return { kind: 'building', ...houseOf(unit) };
    case 'vehicle':
      return { kind: 'vehicle', sails: ground.water(at.hx, at.hy) };
    case 'monster':
      // A monster stands on the ground as a person does.
      return { kind: 'person' };
    default:
      return { kind: unit.kind };
  }
}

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
const NO_GROUP_FORMS: ReadonlySet<unknown> = new Set(['none', ...Object.values(UNTAGGED_GROUPS)]);

/**
 * The rules with a condition that counts or finds the units of `seat` no group holds: a group field set
 * to an untagged group or `none` on a line for that seat, its own in a rule that runs for each seat, or
 * for no player at all. A start's units are such units, so a start's edit changes what those rules count.
 */
export function untaggedCounters(script: ScriptDocument, seat: Unit['seat']): RuleId[] {
  return script.folders.flatMap((folder) =>
    folder.rules
      .filter((rule) =>
        rule.conditions.some((line) => {
          const fields = GOAL_FIELDS[line.kind];
          if (!fields.some((field) => NO_GROUP_FORMS.has(storedIn(line, field)))) return false;
          if (!fields.some((field) => field.name === SEAT_FIELD)) return true;
          return seatsHeld(rule, storedIn(line, SEAT_FIELD)).includes(seat);
        }),
      )
      .map((rule) => rule.id),
  );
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

function placedUnit(unit: NewUnit, id: UnitId, { hx, hy }: MapNode): Unit {
  return { ...unit, id, hx, hy };
}
