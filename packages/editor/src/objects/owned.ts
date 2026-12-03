import { type MapNode, MILITARY_ROW_SPACING, type PeopleIndex, type Seat } from '@open-northland/data';
import {
  MAX_LONG_LIST_ENTRIES,
  onSeatPeople,
  peopleOnSeat,
  type ScriptDocument,
  seatTribes,
  type UnitId,
} from '@open-northland/map-format';
import { freeId, freeIds, type IdRefusal } from '../model/index.js';
import { START_SURROUNDINGS_HEXES } from '../players/kits.js';
import { nodesWithin, placeShapes, type StartGround } from '../players/placing.js';
import { type Start, startOf } from '../players/start-units.js';
import type { HeadquartersTest } from '../players/starts.js';
import { placementRefusal, shapeOf, standingOf, withPushed } from '../players/units.js';
import { type EquipmentHolds, equipmentOfJob } from './equipment.js';
import { type BodyTakes, bodyOfJob } from './person-fields.js';
import { jobOfPerson, personAs } from './played.js';

type Unit = ScriptDocument['units'][number];
type Person = Extract<Unit, { readonly kind: 'person' }>;

/** A unit a seat owns that the Objects stage places one at a time: a building, a person, a monster, a
 *  vehicle or a signpost. Animals are placed as herds. */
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
type OwnedRefusal = IdRefusal | 'unitsFull' | 'waterOnly' | 'landOnly' | 'noRoom' | 'taken';

/** An owned unit's edit refused, with the unit in the way. */
export interface OwnedRefused {
  readonly refused: OwnedRefusal;
  readonly by?: Unit;
}

/** An owned unit's edit: the script it makes and the units it put on a node they did not hold, the edited
 *  unit first; or why not. */
export type OwnedChange =
  | { readonly script: ScriptDocument; readonly placed: readonly Unit[] }
  | OwnedRefused;

/** Whether a vehicle of type `vehicle` sails, as a ship does on water alone; every other vehicle drives on
 *  land. */
export type Sails = (vehicle: string) => boolean;

/** The units within {@link NEAR_NODES} of a node, and maybe a few more: those that can block a unit put
 *  there or be pushed aside by it. */
export type UnitsNear = (at: MapNode) => readonly Unit[];

/** What a unit's edit reads besides the script: the map's ground with the take of the leaving units
 *  waived, the start the unit joins there, which vehicles sail, and the units near its node. */
export interface OwnedScope {
  readonly ground: StartGround;
  readonly start: Start | null;
  readonly sails: Sails;
  readonly near: UnitsNear;
}

/** How far from the node an edit puts a unit on the units of the map can block it or be pushed aside:
 *  more than the rings a pushed unit searches (16) and twice the reach of the content's largest
 *  footprint (a wonder's margin reaches 22 node rows from its anchor). An editor design value. */
const NEAR_NODES = 64;

/**
 * The units of `units` by squares {@link NEAR_NODES} across: a pass over them once, then a look at the
 * nine squares round a node, so a unit's trial costs the units near it, not the map's.
 */
export function unitsNear(units: readonly Unit[]): UnitsNear {
  const squares = new Map<string, Unit[]>();
  const keyOf = (column: number, row: number): string => `${column},${row}`;
  for (const unit of units) {
    const key = keyOf(Math.floor(unit.hx / NEAR_NODES), Math.floor(unit.hy / NEAR_NODES));
    const held = squares.get(key);
    if (held === undefined) squares.set(key, [unit]);
    else held.push(unit);
  }
  return ({ hx, hy }) => {
    const column = Math.floor(hx / NEAR_NODES);
    const row = Math.floor(hy / NEAR_NODES);
    const near: Unit[] = [];
    for (let y = row - 1; y <= row + 1; y++)
      for (let x = column - 1; x <= column + 1; x++) near.push(...(squares.get(keyOf(x, y)) ?? []));
    return near;
  };
}

/** A person to place, its id and node not yet given. */
export type NewPerson = Extract<NewOwnedUnit, { readonly kind: 'person' }>;
/** A monster to place, its id and node not yet given. */
export type NewMonster = Extract<NewOwnedUnit, { readonly kind: 'monster' }>;

/**
 * The nodes of a fill dragged from node `from` to node `to`: ranks across the rectangle between them, a
 * person on every node of a rank and the ranks as far apart as a group of fighters stands in the game
 * ({@link MILITARY_ROW_SPACING} node rows, so every rank has the same half-node shift). The rank of `from`
 * comes first, and each rank from `from`'s side.
 */
export function formationCells(from: MapNode, to: MapNode): MapNode[] {
  const across = to.hx >= from.hx ? 1 : -1;
  const down = to.hy >= from.hy ? MILITARY_ROW_SPACING : -MILITARY_ROW_SPACING;
  const files = Math.abs(to.hx - from.hx) + 1;
  const ranks = Math.floor(Math.abs(to.hy - from.hy) / MILITARY_ROW_SPACING) + 1;
  const cells: MapNode[] = [];
  for (let rank = 0; rank < ranks; rank++)
    for (let file = 0; file < files; file++)
      cells.push({ hx: from.hx + file * across, hy: from.hy + rank * down });
  return cells;
}

/**
 * `script` with a person like `person` on each of `cells` under new ids, in their order, as one edit; or
 * why not: the ids ran out, or the script would hold more units than the format takes. The cells are nodes
 * of their own, each one {@link ownedRefusal} lets the person stand on: a person stands on his node alone
 * and pushes nobody, so the people of one fill never stand in each other's way. Its cost is a pass over
 * the units.
 */
export function placePeople(
  script: ScriptDocument,
  person: NewPerson | NewMonster,
  cells: readonly MapNode[],
): { readonly script: ScriptDocument; readonly placed: readonly Unit[] } | OwnedRefused {
  if (script.units.length + cells.length > MAX_LONG_LIST_ENTRIES) return { refused: 'unitsFull' };
  const ids = freeIds(
    'u',
    script.units.map((unit) => unit.id),
    cells.length,
  );
  if (ids === null) return { refused: 'noFreeId' };
  const placed = cells.flatMap((at, index) => {
    const id = ids[index];
    return id === undefined ? [] : [{ ...person, id, hx: at.hx, hy: at.hy }];
  });
  return { script: { ...script, units: [...script.units, ...placed] }, placed };
}

/** A seat's start and the nodes of its surroundings, as `hy * width + hx`, which a unit placed there
 *  joins. */
export interface StartReach {
  readonly start: Start;
  readonly around: ReadonlySet<number>;
  readonly width: number;
}

/** The start of `seat` with its surroundings ({@link START_SURROUNDINGS_HEXES} round its headquarters);
 *  null for a seat without a start. Its cost is a pass over the units and the surroundings' nodes, so a
 *  caller keeps it while the script stands. `width` and `height` are the lattice's nodes. */
export function startReach(
  script: ScriptDocument,
  seat: Seat,
  isHeadquarters: HeadquartersTest,
  width: number,
  height: number,
): StartReach | null {
  const start = startOf(script, seat, isHeadquarters, width, height);
  if (start === null) return null;
  return { start, around: nodesWithin(start.headquarters, START_SURROUNDINGS_HEXES, width, height), width };
}

/**
 * The start a unit on `at` belongs to, of `reach`: the seat's start when `at` lies within its
 * surroundings, as `startOf` takes a unit no group holds and no line names; null outside it or without a
 * start.
 */
export function joinedStart(reach: StartReach | null, at: MapNode): Start | null {
  return reach?.around.has(at.hy * reach.width + at.hx) ? reach.start : null;
}

/**
 * Why `unit` may not stand exactly on its node, naming the unit in the way, or null where it may, as
 * {@link placeOwned} and {@link restandOwned} would take it; the unit of id `replacing` leaves its node.
 * It costs the units near the node, so a pointer may ask it on every node it passes.
 */
export function ownedRefusal(
  unit: OwnedUnit,
  replacing: UnitId | null,
  scope: OwnedScope,
): OwnedRefused | null {
  const fitted = fit(unit, replacing, scope);
  return 'refused' in fitted ? fitted : null;
}

/**
 * `script` with `unit` standing exactly on `at` under a new id, or why not, naming the unit in the way. The
 * placement keeps the game's load rules (`placeShapes`): a unit of the start it joins ({@link joinedStart})
 * that a placed building stands its walls or door on moves to the nearest free node; any other unit in the
 * way refuses. A ship stands on water, every other unit on land.
 */
export function placeOwned(
  script: ScriptDocument,
  unit: NewOwnedUnit,
  at: MapNode,
  scope: OwnedScope,
): OwnedChange {
  if (script.units.length >= MAX_LONG_LIST_ENTRIES) return { refused: 'unitsFull' };
  const id = freeId(
    'u',
    script.units.map((each) => each.id),
  );
  if (id === null) return { refused: 'noFreeId' };
  return stood(script, { ...unit, id, hx: at.hx, hy: at.hy }, null, scope);
}

/**
 * `script` with unit `unit.id` replaced by `unit`, every field the format stores kept as `unit` holds
 * them, standing exactly on its node: a move, or a building on another level of its chain. As
 * {@link placeOwned} places it, the unit's own take waived in the ground. Null when the script holds no
 * such unit.
 */
export function restandOwned(script: ScriptDocument, unit: OwnedUnit, scope: OwnedScope): OwnedChange | null {
  const at = script.units.findIndex((each) => each.id === unit.id);
  if (at < 0) return null;
  return stood(script, unit, at, scope);
}

/** A placement that found every unit its node. */
type Placed = Exclude<ReturnType<typeof placeShapes>, { readonly unplaced: number }>;

/** Where `unit` stands among the units near it, the unit of id `replacing` left out: the placement and
 *  the units it stood aside, or why not. */
function fit(
  unit: OwnedUnit,
  replacing: UnitId | null,
  { ground, start, sails, near }: OwnedScope,
): { readonly placing: Placed; readonly standing: readonly Unit[] } | OwnedRefused {
  // A vehicle sails or drives by its type, never by the node it is put on.
  if (unit.kind === 'vehicle' && sails(unit.vehicleType) !== ground.water(unit.hx, unit.hy))
    return { refused: sails(unit.vehicleType) ? 'waterOnly' : 'landOnly' };
  const standing = near(unit).filter(
    (other) =>
      other.id !== replacing &&
      Math.abs(other.hx - unit.hx) <= NEAR_NODES &&
      Math.abs(other.hy - unit.hy) <= NEAR_NODES,
  );
  const pushable = new Set(start?.units.map((each) => each.id));
  const placing = placeShapes(
    ground,
    [{ shape: shapeOf(unit, ground, unit), at: unit }],
    standingOf(standing, ground, pushable),
    true,
  );
  return 'unplaced' in placing ? placementRefusal(placing, standing) : { placing, standing };
}

/** `script` with `unit` on its node, in place of the unit at index `replacing` or after the others. */
function stood(
  script: ScriptDocument,
  unit: OwnedUnit,
  replacing: number | null,
  scope: OwnedScope,
): OwnedChange {
  const fitted = fit(unit, replacing === null ? null : (script.units[replacing]?.id ?? null), scope);
  if ('refused' in fitted) return fitted;
  const { placing, standing } = fitted;
  const kept =
    replacing === null ? script.units : script.units.map((each, at) => (at === replacing ? unit : each));
  const shoved = withPushed(replacing === null ? [...kept, unit] : kept, standing, placing.pushed);
  return { script: { ...script, units: shoved.units }, placed: [unit, ...shoved.moved] };
}

/**
 * `script` with the units of `ids` owned by `seat`, their other fields kept, and without the crew ties
 * the change leaves across two owners, which the game would drop at load: it seats a crew only of the
 * vehicle's owner. A vehicle given away with its crew keeps it. A person and a vehicle stay of the
 * people they were: one of its former seat's people names it, and one names none that is of its new
 * seat's. Unchanged where no unit of `ids` changes owner. Its cost is a pass over the units.
 */
export function setOwner(script: ScriptDocument, ids: ReadonlySet<UnitId>, seat: Seat): ScriptDocument {
  const given = new Set<UnitId>();
  for (const unit of script.units)
    if (ids.has(unit.id) && isOwnedUnit(unit) && unit.seat !== seat) given.add(unit.id);
  if (given.size === 0) return script;
  const seatOf = (unit: Unit): Unit['seat'] => (given.has(unit.id) ? seat : unit.seat);
  const vehicles = new Map<UnitId, Unit['seat']>();
  for (const unit of script.units) if (unit.kind === 'vehicle') vehicles.set(unit.id, seatOf(unit));
  const tribeOf = seatTribes(script);
  const handed = (unit: Unit): Unit => {
    if (unit.kind !== 'person' && unit.kind !== 'vehicle') return { ...unit, seat };
    const before = typeof unit.seat === 'number' ? tribeOf(unit.seat) : undefined;
    return onSeatPeople({ ...unit, seat }, before, tribeOf(seat));
  };
  return {
    ...script,
    units: script.units.map((unit) => {
      const owned = given.has(unit.id) ? handed(unit) : unit;
      if (owned.kind !== 'person' || owned.crews === undefined) return owned;
      const vehicle = owned.crews.vehicle;
      const crosses = vehicles.has(vehicle) && vehicles.get(vehicle) !== owned.seat;
      if (!crosses || !(given.has(owned.id) || given.has(vehicle))) return owned;
      const { crews: _, ...rest } = owned;
      return rest;
    }),
  };
}

/** What a trade lets its person hold and be: the goods he may hold, and whether he takes a body of his
 *  own; and the content's people, which name the person of a job. */
export interface TradeRules {
  readonly holds: EquipmentHolds;
  readonly takesBody: BodyTakes;
  readonly people: PeopleIndex;
}

/**
 * `script` with the person of `id` taking up the trade the content plays as job `job`, written as the
 * identity that names it among his people, a soldier's weapon with it; its other fields kept but the
 * goods and the body of his own the new trade may not take. A man of no people, who has no people, takes
 * none, and neither does anyone a job no person of his people is named by.
 */
export function setJob(script: ScriptDocument, id: UnitId, job: string, rules: TradeRules): ScriptDocument {
  const at = script.units.findIndex((unit) => unit.id === id);
  const unit = script.units[at];
  if (unit?.kind !== 'person' || unit.noPeople === true) return script;
  if (jobOfPerson(rules.people)(unit) === job) return script;
  const own = seatTribes(script)(unit.seat);
  const tribe = peopleOnSeat(unit.tribe, own);
  const named = tribe === undefined ? undefined : personAs(unit, { tribe, job }, own, rules.people);
  if (named === undefined) return script;
  const person = fittedToJob(named, job, rules);
  return { ...script, units: script.units.map((each, index) => (index === at ? person : each)) };
}

/** `person`, whom the content plays as job `job`, without the goods and the body of his own that trade
 *  may not take. */
export function fittedToJob(person: Person, job: string, rules: TradeRules): Person {
  const { equipment: _held, ...rest } = bodyOfJob(person, job, rules.takesBody);
  const equipment = equipmentOfJob(person.equipment, job, rules.holds);
  return equipment === undefined ? rest : { ...rest, equipment };
}
