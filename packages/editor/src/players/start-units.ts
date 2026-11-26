import type { ScriptDocument, Seat } from '@open-northland/data/map-format';
import { KIT_IDS, KITS, type Kit, type KitId, type KitStock } from './kits.js';
import { offsetNode, placeShapes, type StartGround, type StartNode, shiftedNode } from './placing.js';
import { type HeadquartersTest, seatHoldings } from './starts.js';
import {
  type NewUnit,
  placementRefusal,
  replaceUnits,
  type StartChange,
  seatUnits,
  shapeOf,
  standingOf,
  type WantedUnit,
  withoutUnits,
} from './units.js';

type Unit = ScriptDocument['units'][number];
type Building = Extract<Unit, { kind: 'building' }>;
type Stock = NonNullable<Building['stock']>;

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

/** The unit `seat` starts at (FORMAT.md "Places, groups, units"); null for a seat without a unit. */
export function startUnitOf(
  script: ScriptDocument,
  seat: Seat,
  isHeadquarters: HeadquartersTest,
): Unit | null {
  return seatHoldings(seatUnits(script, seat), isHeadquarters).get(seat)?.start ?? null;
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
  return units === null ? null : replaceUnits(script, new Set(), units, ground, true);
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
  const leaving = new Set(order);
  const standing = script.units.filter((unit) => !leaving.has(unit));
  const placing = placeShapes(
    ground,
    order.map((unit) => ({ shape: shapeOf(unit, ground, unit), at: shiftedNode(unit, start, anchor) })),
    standingOf(standing, ground),
    true,
  );
  if ('unplaced' in placing) return placementRefusal(placing, standing);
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
  return replaceUnits(stocked, removed, headquarters === null ? units : units.slice(1), ground);
}

/** `script` with the stock of building `id` set to `stock`, rows of no goods left out. */
export function withStock(script: ScriptDocument, id: string, stock: readonly KitStock[]): ScriptDocument {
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
  return replaceUnits(script, new Set(), added, ground);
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
    new Set(),
    [{ unit: { kind: 'building', seat, house, level }, at: start }],
    ground,
  );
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
