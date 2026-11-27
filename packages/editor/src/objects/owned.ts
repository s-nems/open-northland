import {
  MAX_LONG_LIST_ENTRIES,
  type ScriptDocument,
  type Seat,
  type UnitId,
} from '@open-northland/data/map-format';
import { freeId, type IdRefusal } from '../model/index.js';
import { START_SURROUNDINGS_HEXES } from '../players/kits.js';
import { nodesWithin, placeShapes, type StartGround, type StartNode } from '../players/placing.js';
import { type Start, startOf } from '../players/start-units.js';
import type { HeadquartersTest } from '../players/starts.js';
import { placementRefusal, shapeOf, standingOf, withPushed } from '../players/units.js';

type Unit = ScriptDocument['units'][number];

/** A unit a seat owns that the Objects stage places one at a time: a building, a person, a vehicle or a
 *  signpost (UI.md "Obiekty", „Budynki i ludzie”). Animals are placed as herds. */
export type OwnedUnit = Exclude<Unit, { readonly kind: 'animal' }>;

/** An owned unit to place, its id and node not yet given. */
export type NewOwnedUnit = OwnedUnit extends infer Each
  ? Each extends OwnedUnit
    ? Omit<Each, 'id' | 'hx' | 'hy'>
    : never
  : never;

/** Whether `unit` is one the Objects stage places one at a time. */
export const isOwnedUnit = (unit: Unit): unit is OwnedUnit => unit.kind !== 'animal';

/** Why an owned unit's edit changed nothing: the ids ran out, the script holds as many units as the format
 *  takes, a ship's node is no water or a land vehicle's is, the unit does not fit its node (`noRoom`), or
 *  a unit of the map stands in its way (`taken`). */
export type OwnedRefusal = IdRefusal | 'unitsFull' | 'waterOnly' | 'landOnly' | 'noRoom' | 'taken';

/** Whether a vehicle of type `vehicle` sails, as a ship does on water alone; every other vehicle drives on
 *  land. */
export type Sails = (vehicle: string) => boolean;

/** An owned unit's edit: the script it makes and the units it put on a node they did not hold, the edited
 *  unit first; or why not, with the unit in the way. */
export type OwnedChange =
  | { readonly script: ScriptDocument; readonly placed: readonly Unit[] }
  | { readonly refused: OwnedRefusal; readonly by?: Unit };

/** How far from the node an edit puts a unit on the units of the map can block it or be pushed aside:
 *  more than the rings a pushed unit searches (16) and twice the reach of the content's largest
 *  footprint (a wonder's margin reaches 22 node rows from its anchor). An editor design value. */
const NEAR_NODES = 64;

/**
 * The start of `seat` a unit on `at` belongs to: the seat's start when `at` lies within
 * {@link START_SURROUNDINGS_HEXES} of its headquarters, as `startOf` takes a unit no group holds and no
 * line names; null for a node outside it or a seat without a start. `width` and `height` are the
 * lattice's nodes.
 */
export function joinedStart(
  script: ScriptDocument,
  seat: Seat,
  at: StartNode,
  isHeadquarters: HeadquartersTest,
  width: number,
  height: number,
): Start | null {
  const start = startOf(script, seat, isHeadquarters, width, height);
  if (start === null) return null;
  const around = nodesWithin(start.headquarters, START_SURROUNDINGS_HEXES, width, height);
  return around.has(at.hy * width + at.hx) ? start : null;
}

/**
 * `script` with `unit` standing exactly on `at` under a new id, or why not, naming the unit in the way
 * (UI.md "Refusal"). The placement keeps the game's load rules (`placeShapes`): a unit of `start`, the
 * start it joins ({@link joinedStart}), that a placed building stands its walls or door on moves to the
 * nearest free node; any other unit in the way refuses. A ship stands on water, every other unit on land
 * (`sails`). `ground` is the map's ground with the take of `start`'s units waived.
 */
export function placeOwned(
  script: ScriptDocument,
  unit: NewOwnedUnit,
  at: StartNode,
  ground: StartGround,
  start: Start | null,
  sails: Sails,
): OwnedChange {
  if (script.units.length >= MAX_LONG_LIST_ENTRIES) return { refused: 'unitsFull' };
  const id = freeId(
    'u',
    script.units.map((each) => each.id),
  );
  if (id === null) return { refused: 'noFreeId' };
  return stood(script, { ...unit, id, hx: at.hx, hy: at.hy }, null, ground, start, sails);
}

/**
 * `script` with unit `unit.id` replaced by `unit`, every field the format stores kept as `unit` holds
 * them, standing exactly on its node: a move, or a building on another level of its chain. As
 * {@link placeOwned} places it, the unit's own take waived in `ground` with those of `start`'s units.
 * Null when the script holds no such unit.
 */
export function restandOwned(
  script: ScriptDocument,
  unit: OwnedUnit,
  ground: StartGround,
  start: Start | null,
  sails: Sails,
): OwnedChange | null {
  const at = script.units.findIndex((each) => each.id === unit.id);
  if (at < 0) return null;
  return stood(script, unit, at, ground, start, sails);
}

/** `script` with `unit` on its node, in place of the unit at index `replacing` or after the others. */
function stood(
  script: ScriptDocument,
  unit: OwnedUnit,
  replacing: number | null,
  ground: StartGround,
  start: Start | null,
  sails: Sails,
): OwnedChange {
  // A vehicle sails or drives by its type, never by the node it is put on.
  if (unit.kind === 'vehicle' && sails(unit.vehicle) !== ground.water(unit.hx, unit.hy))
    return { refused: sails(unit.vehicle) ? 'waterOnly' : 'landOnly' };
  const near = (other: Unit) =>
    Math.abs(other.hx - unit.hx) <= NEAR_NODES && Math.abs(other.hy - unit.hy) <= NEAR_NODES;
  const standing = script.units.filter((other, at) => at !== replacing && near(other));
  const pushable = new Set(start?.units.map((each) => each.id));
  const placing = placeShapes(
    ground,
    [{ shape: shapeOf(unit, ground, unit), at: unit }],
    standingOf(standing, ground, pushable),
    true,
  );
  if ('unplaced' in placing) return placementRefusal(placing, standing);
  const kept =
    replacing === null ? script.units : script.units.map((each, at) => (at === replacing ? unit : each));
  const shoved = withPushed(replacing === null ? [...kept, unit] : kept, standing, placing.pushed);
  return { script: { ...script, units: shoved.units }, placed: [unit, ...shoved.moved] };
}

/** `script` with the unit of `id` owned by `seat`, its other fields kept; unchanged for a unit it does not
 *  hold or one `seat` owns already. */
export function setOwner(script: ScriptDocument, id: UnitId, seat: Seat): ScriptDocument {
  return withUnit(script, id, (unit) => (unit.seat === seat ? unit : { ...unit, seat }));
}

/** `script` with the person of `id` taking up trade `job`, its other fields kept. */
export function setJob(script: ScriptDocument, id: UnitId, job: string): ScriptDocument {
  return withUnit(script, id, (unit) =>
    unit.kind !== 'person' || unit.job === job ? unit : { ...unit, job },
  );
}

/** `script` with the owned unit of `id` as `change` makes it; the very script where it changes nothing. */
function withUnit(
  script: ScriptDocument,
  id: UnitId,
  change: (unit: OwnedUnit) => OwnedUnit,
): ScriptDocument {
  const at = script.units.findIndex((unit) => unit.id === id);
  const unit = script.units[at];
  if (unit === undefined || !isOwnedUnit(unit)) return script;
  const next = change(unit);
  if (next === unit) return script;
  return { ...script, units: script.units.map((each, index) => (index === at ? next : each)) };
}
