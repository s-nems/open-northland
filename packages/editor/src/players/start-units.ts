import type { ScriptDocument, Seat, UnitId } from '@open-northland/data/map-format';
import { freeId, type IdRefusal } from '../model/index.js';
import { KIT_IDS, KITS, type Kit, type KitId, type KitStock } from './kits.js';
import {
  offsetNode,
  type PlacedShape,
  placeShapes,
  type StartGround,
  type StartNode,
  shiftedNode,
} from './placing.js';
import { type HeadquartersTest, seatHoldings } from './starts.js';

type Unit = ScriptDocument['units'][number];
type Building = Extract<Unit, { kind: 'building' }>;
type Person = Extract<Unit, { kind: 'person' }>;
type Stock = NonNullable<Building['stock']>;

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

/** Why an edit of a start changed nothing: the units' ids ran out, or a unit found no node to stand on. */
export type StartRefusal = IdRefusal | 'noRoom';

/** A start's edit: the script it makes and the units it put on a node they did not hold, or why not. */
export type StartChange =
  | { readonly script: ScriptDocument; readonly placed: readonly Unit[] }
  | { readonly refused: StartRefusal };

/** What a building's house record and level are for a tribe. */
export interface HouseOf {
  /** The headquarters a start of `tribe` stands as; undefined for a tribe with none. */
  headquarters(tribe: string): { readonly house: string; readonly level: number } | undefined;
  /** The house record `tribe` raises the building of record `house` at `level` as; undefined for one it
   *  has not. */
  forTribe(
    house: string,
    level: number,
    tribe: string,
  ): { readonly house: string; readonly level: number } | undefined;
}

/** The units of `seat`, in the script's order. */
export function seatUnits(script: ScriptDocument, seat: Seat): readonly Unit[] {
  return script.units.filter((unit) => unit.seat === seat);
}

/** The unit `seat` starts at (FORMAT.md "Places, groups, units"); null for a seat without a unit. */
export function startUnitOf(
  script: ScriptDocument,
  seat: Seat,
  isHeadquarters: HeadquartersTest,
): Unit | null {
  return seatHoldings(seatUnits(script, seat), isHeadquarters).get(seat)?.start ?? null;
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

/**
 * `script` without the units of `ids`, and without what names them: the family links, a person's home
 * or workplace and the vehicle a person crews.
 */
export function withoutUnits(script: ScriptDocument, ids: ReadonlySet<string>): ScriptDocument {
  if (!script.units.some((unit) => ids.has(unit.id))) return script;
  const units = script.units.flatMap((unit): Unit[] => {
    if (ids.has(unit.id)) return [];
    if (unit.kind !== 'person') return [unit];
    const attached = unit.attachedTo?.filter((id) => !ids.has(id));
    const crewsGone = unit.crews !== undefined && ids.has(unit.crews.vehicle);
    if (attached?.length === unit.attachedTo?.length && !crewsGone) return [unit];
    const { attachedTo: _, crews, ...rest } = unit;
    const kept: Person = { ...rest };
    if (attached !== undefined && attached.length > 0) kept.attachedTo = attached;
    if (crews !== undefined && !crewsGone) kept.crews = crews;
    return [kept];
  });
  const families = script.families.filter((link) =>
    link.kind === 'marry'
      ? !ids.has(link.woman) && !ids.has(link.man)
      : !ids.has(link.child) && !ids.has(link.woman),
  );
  return { ...script, units, families };
}

/**
 * `script` without the units of `removed` and with `added` standing on their nodes or the nearest the
 * ground lets them, beside the units of `seat` that stay, each under a new id. Refused when the ids run
 * out or a unit finds no node.
 */
export function replaceUnits(
  script: ScriptDocument,
  seat: Seat,
  removed: ReadonlySet<string>,
  added: readonly WantedUnit[],
  ground: StartGround,
): StartChange {
  const staying = seatUnits(script, seat).filter((unit) => !removed.has(unit.id));
  const placing = placeShapes(
    ground,
    added.map(({ unit, at }) => ({ shape: shapeOf(unit, ground, at), at })),
    staying.map((unit) => ({ shape: shapeOf(unit, ground, unit), at: unit })),
  );
  if ('unplaced' in placing) return { refused: 'noRoom' };
  const kept = withoutUnits(script, removed);
  const placed: Unit[] = [];
  let last: UnitId | null = null;
  for (const [at, node] of placing.nodes.entries()) {
    const wanted = added[at];
    if (wanted === undefined) continue;
    last = freeId('u', last === null ? kept.units.map((each) => each.id) : [last]);
    if (last === null) return { refused: 'noFreeId' };
    placed.push(placedUnit(wanted.unit, last, node));
  }
  return { script: { ...kept, units: [...kept.units, ...placed] }, placed };
}

function placedUnit(unit: NewUnit, id: UnitId, { hx, hy }: StartNode): Unit {
  return { ...unit, id, hx, hy };
}

/** The units of `kit` for a start of `tribe` on `anchor`: its headquarters there with the kit's stock,
 *  then its people at their offsets. Null for a tribe without a headquarters. */
export function kitUnits(
  kit: Kit,
  seat: Seat,
  tribe: string,
  houses: HouseOf,
  anchor: StartNode,
): readonly WantedUnit[] | null {
  const headquarters = houses.headquarters(tribe);
  if (headquarters === undefined) return null;
  return [
    { unit: { kind: 'building', seat, ...headquarters, ...stockField(kit.stock) }, at: anchor },
    ...kit.people.map(({ job, at, gathers }) => ({
      unit: { kind: 'person' as const, seat, tribe, job, ...(gathers === undefined ? {} : { gathers }) },
      at: offsetNode(anchor, at),
    })),
  ];
}

const stockField = (stock: readonly KitStock[]): { stock?: Stock } =>
  stock.length === 0 ? {} : { stock: stock.map(({ good, count }) => ({ good, count })) };

/**
 * `script` with `seat`'s start of `kit` on `anchor`, which the caller found its headquarters fits: the
 * seat holds no unit yet. Null for a tribe without a headquarters.
 */
export function placeStart(
  script: ScriptDocument,
  seat: Seat,
  kit: KitId,
  houses: HouseOf,
  anchor: StartNode,
  ground: StartGround,
): StartChange | null {
  const tribe = script.seats.find((entry) => entry.seat === seat)?.tribe;
  const units = tribe === undefined ? null : kitUnits(KITS[kit], seat, tribe, houses, anchor);
  return units === null ? null : replaceUnits(script, seat, new Set(), units, ground);
}

/**
 * `script` with every unit of `seat` moved as its start moves to `anchor`, the start first and its
 * buildings before the rest, each on its moved node or the nearest the ground lets it. The caller found
 * the start fits on `anchor`.
 */
export function moveStart(
  script: ScriptDocument,
  seat: Seat,
  anchor: StartNode,
  ground: StartGround,
  isHeadquarters: HeadquartersTest,
): StartChange {
  const start = startUnitOf(script, seat, isHeadquarters);
  if (start === null) return { script, placed: [] };
  const units = seatUnits(script, seat);
  const order = [
    start,
    ...units.filter((unit) => unit !== start && unit.kind === 'building'),
    ...units.filter((unit) => unit !== start && unit.kind !== 'building'),
  ];
  const placing = placeShapes(
    ground,
    order.map((unit) => ({ shape: shapeOf(unit, ground, unit), at: shiftedNode(unit, start, anchor) })),
  );
  if ('unplaced' in placing) return { refused: 'noRoom' };
  const moved = new Map(order.map((unit, at) => [unit, placing.nodes[at] ?? unit]));
  const placed: Unit[] = [];
  const next = script.units.map((unit) => {
    const node = moved.get(unit);
    if (node === undefined || (node.hx === unit.hx && node.hy === unit.hy)) return unit;
    const shifted = { ...unit, hx: node.hx, hy: node.hy };
    placed.push(shifted);
    return shifted;
  });
  return placed.length === 0 ? { script, placed } : { script: { ...script, units: next }, placed };
}

/**
 * `script` with `seat`'s people, buildings and stock those of `kit`, round the seat's start: the start's
 * headquarters stays on its node with the kit's stock, or the kit's stands there where the start had
 * none; every other building and person of the seat goes. Its vehicles, animals and signposts stay.
 */
export function setKit(
  script: ScriptDocument,
  seat: Seat,
  kit: KitId,
  houses: HouseOf,
  ground: StartGround,
  isHeadquarters: HeadquartersTest,
): StartChange | null {
  const start = startUnitOf(script, seat, isHeadquarters);
  const tribe = script.seats.find((entry) => entry.seat === seat)?.tribe;
  if (start === null || tribe === undefined) return null;
  const units = kitUnits(KITS[kit], seat, tribe, houses, start);
  if (units === null) return null;
  const headquarters = start.kind === 'building' && isHeadquarters(start.house, start.level) ? start : null;
  const removed = new Set(
    seatUnits(script, seat)
      .filter((unit) => unit !== headquarters && (unit.kind === 'building' || unit.kind === 'person'))
      .map((unit) => unit.id),
  );
  const stocked = headquarters === null ? script : withStock(script, headquarters.id, KITS[kit].stock);
  return replaceUnits(stocked, seat, removed, headquarters === null ? units : units.slice(1), ground);
}

/** `script` with the stock of building `id` set to `stock`, rows of no goods left out. */
function withStock(script: ScriptDocument, id: string, stock: readonly KitStock[]): ScriptDocument {
  return {
    ...script,
    units: script.units.map((unit) => {
      if (unit.id !== id || unit.kind !== 'building') return unit;
      const { stock: _, ...rest } = unit;
      return { ...rest, ...stockField(stock.filter((row) => row.count > 0)) };
    }),
  };
}

/** The building that holds `seat`'s stock (UI.md „Zapasy”): its start's headquarters, else its first
 *  building; null without one. */
export function stockHolder(
  script: ScriptDocument,
  seat: Seat,
  isHeadquarters: HeadquartersTest,
): Building | null {
  const start = startUnitOf(script, seat, isHeadquarters);
  if (start?.kind === 'building' && isHeadquarters(start.house, start.level)) return start;
  return seatUnits(script, seat).find((unit): unit is Building => unit.kind === 'building') ?? null;
}

/** `script` with `count` of `good` in the stock of building `id`; 0 takes the good out. */
export function setStock(script: ScriptDocument, id: string, good: string, count: number): ScriptDocument {
  const holder = script.units.find((unit): unit is Building => unit.id === id && unit.kind === 'building');
  if (holder === undefined) return script;
  const rows = holder.stock ?? [];
  const held = rows.find((row) => row.good === good);
  if ((held?.count ?? 0) === count) return script;
  const next =
    held === undefined
      ? [...rows, { good, count }]
      : rows.map((row) => (row === held ? { good, count } : row)).filter((row) => row.count > 0);
  return withStock(script, id, next);
}

/**
 * `script` with `count` people of trade `job` in `seat`'s start: the last of them go, or new ones of the
 * seat's tribe stand at the free nodes nearest the start.
 */
export function setPeople(
  script: ScriptDocument,
  seat: Seat,
  job: string,
  count: number,
  ground: StartGround,
  isHeadquarters: HeadquartersTest,
): StartChange {
  const start = startUnitOf(script, seat, isHeadquarters);
  const tribe = script.seats.find((entry) => entry.seat === seat)?.tribe;
  if (start === null || tribe === undefined) return { script, placed: [] };
  const held = seatUnits(script, seat).filter((unit) => unit.kind === 'person' && unit.job === job);
  if (count <= held.length) {
    return { script: withoutUnits(script, new Set(held.slice(count).map((unit) => unit.id))), placed: [] };
  }
  const person: NewUnit = { kind: 'person', seat, tribe, job };
  const added = Array.from({ length: count - held.length }, () => ({ unit: person, at: start }));
  return replaceUnits(script, seat, new Set(), added, ground);
}

/** `script` with a building of record `house` at `level` for `seat`, on the free ground nearest its
 *  start. */
export function addBuilding(
  script: ScriptDocument,
  seat: Seat,
  house: string,
  level: number,
  ground: StartGround,
  isHeadquarters: HeadquartersTest,
): StartChange {
  const start = startUnitOf(script, seat, isHeadquarters);
  if (start === null) return { script, placed: [] };
  return replaceUnits(
    script,
    seat,
    new Set(),
    [{ unit: { kind: 'building', seat, house, level }, at: start }],
    ground,
  );
}

/** What copying a start did: the script, the units it put on the map, the units no target's tribe
 *  raises, and the seats without a start, which took the papers and the bans alone. */
export type CopyChange =
  | {
      readonly script: ScriptDocument;
      readonly placed: readonly Unit[];
      readonly skipped: number;
      readonly unplaced: readonly Seat[];
    }
  | { readonly refused: StartRefusal };

/** `unit` of the start being copied, as a unit of `seat` and `tribe`: a building under `tribe`'s record,
 *  a person of `tribe`; none of what joins it to the source's other units or groups. Null for a unit
 *  the tribe has no record for, or a kind a start's copy leaves. */
function copiedUnit(unit: Unit, seat: Seat, tribe: string, houses: HouseOf): NewUnit | null {
  if (unit.kind === 'building') {
    const record = houses.forTribe(unit.house, unit.level, tribe);
    if (record === undefined) return null;
    return { kind: 'building', seat, ...record, ...(unit.stock === undefined ? {} : { stock: unit.stock }) };
  }
  if (unit.kind !== 'person') return null;
  const { id: _, hx: __, hy: ___, attachedTo: ____, crews: _____, group: ______, ...rest } = unit;
  return { ...rest, seat, tribe };
}

/**
 * „Skopiuj start innym graczom”: every other seat takes `from`'s people, buildings, stock, papers and map
 * bans, never its place and never its trade offers. A seat with a start keeps its headquarters on its
 * node with `from`'s stock and takes the rest round it, as `from`'s stand round its start; its other
 * buildings and people go. A seat without a start takes the papers and the bans alone.
 */
export function copyStart(
  script: ScriptDocument,
  from: Seat,
  houses: HouseOf,
  groundOf: (seat: Seat) => StartGround,
  isHeadquarters: HeadquartersTest,
): CopyChange {
  const source = startUnitOf(script, from, isHeadquarters);
  const sourceTribe = script.seats.find((entry) => entry.seat === from)?.tribe;
  const isStartHeadquarters = (unit: Unit | null): unit is Building =>
    unit?.kind === 'building' && isHeadquarters(unit.house, unit.level);
  const sourceHeadquarters = isStartHeadquarters(source) ? source : null;
  const copied = seatUnits(script, from).filter(
    (unit) => unit !== sourceHeadquarters && (unit.kind === 'building' || unit.kind === 'person'),
  );
  let next = script;
  const placed: Unit[] = [];
  const unplaced: Seat[] = [];
  let skipped = 0;
  for (const entry of script.seats) {
    if (entry.seat === from) continue;
    next = withStartRows(next, from, entry.seat, sourceTribe, entry.tribe);
    const start = startUnitOf(next, entry.seat, isHeadquarters);
    if (start === null || source === null) {
      unplaced.push(entry.seat);
      continue;
    }
    const headquarters = isStartHeadquarters(start) ? start : null;
    const wanted: WantedUnit[] = [];
    const take = (unit: Unit, at: StartNode): void => {
      const made = copiedUnit(unit, entry.seat, entry.tribe, houses);
      if (made === null) skipped += 1;
      else wanted.push({ unit: made, at });
    };
    if (headquarters === null && sourceHeadquarters !== null) take(sourceHeadquarters, start);
    for (const unit of copied) take(unit, shiftedNode(unit, source, start));
    const removed = new Set(
      seatUnits(next, entry.seat)
        .filter((unit) => unit !== headquarters && (unit.kind === 'building' || unit.kind === 'person'))
        .map((unit) => unit.id),
    );
    const stocked =
      headquarters === null ? next : withStock(next, headquarters.id, sourceHeadquarters?.stock ?? []);
    const change = replaceUnits(stocked, entry.seat, removed, wanted, groundOf(entry.seat));
    if ('refused' in change) return change;
    next = change.script;
    placed.push(...change.placed);
  }
  return { script: next, placed, skipped, unplaced };
}

/** `script` with `to`'s papers and permission rows those of `from`, each row of `from`'s tribe written
 *  for `toTribe`. */
function withStartRows(
  script: ScriptDocument,
  from: Seat,
  to: Seat,
  fromTribe: string | undefined,
  toTribe: string,
): ScriptDocument {
  const { papers, permissions } = script.start;
  const copiedPapers = papers.filter((row) => row.seat === from).map((row) => ({ ...row, seat: to }));
  const copiedRows = permissions
    .filter((row) => row.seat === from)
    .map((row) => ({ ...row, seat: to, tribe: row.tribe === fromTribe ? toTribe : row.tribe }));
  return {
    ...script,
    start: {
      ...script.start,
      papers: [...papers.filter((row) => row.seat !== to), ...copiedPapers],
      permissions: [...permissions.filter((row) => row.seat !== to), ...copiedRows],
    },
  };
}

/**
 * The kit whose people, buildings and stock `seat`'s start holds: one headquarters with the kit's stock
 * and the kit's people by trade and gathered good, wherever they stand. Null for a start changed by hand.
 */
export function kitOf(script: ScriptDocument, seat: Seat, isHeadquarters: HeadquartersTest): KitId | null {
  const units = seatUnits(script, seat);
  const buildings = units.filter((unit): unit is Building => unit.kind === 'building');
  const [only] = buildings;
  if (buildings.length !== 1 || only === undefined || !isHeadquarters(only.house, only.level)) return null;
  const people = units.flatMap((unit) =>
    unit.kind === 'person' ? [`${unit.job}:${unit.gathers ?? ''}`] : [],
  );
  const stock = (rows: readonly KitStock[]) =>
    rows
      .map(({ good, count }) => `${good}:${count}`)
      .sort()
      .join();
  const held = stock(only.stock ?? []);
  const shown = people.sort().join();
  return (
    KIT_IDS.find(
      (id) =>
        stock(KITS[id].stock) === held &&
        KITS[id].people
          .map(({ job, gathers }) => `${job}:${gathers ?? ''}`)
          .sort()
          .join() === shown,
    ) ?? null
  );
}
