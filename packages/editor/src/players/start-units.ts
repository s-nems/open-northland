import type { ScriptDocument, Seat } from '@open-northland/data/map-format';
import { KIT_IDS, KITS, type Kit, type KitId, type KitStock, START_SURROUNDINGS_HEXES } from './kits.js';
import { nodesWithin, placeShapes, type StartGround, type StartNode, shiftedNode } from './placing.js';
import type { HeadquartersTest } from './starts.js';
import {
  groupOf,
  type NewUnit,
  namedUnits,
  placementRefusal,
  replaceUnits,
  type StartChange,
  shapeOf,
  standingOf,
  type WantedUnit,
  withoutUnits,
  withPushed,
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

/** A seat's start: its headquarters and the units round it that belong to it. */
export interface Start {
  readonly headquarters: Building;
  /** The headquarters, then the seat's units within {@link START_SURROUNDINGS_HEXES} of it that no group
   *  holds and no line of the script names, in the script's order. */
  readonly units: readonly Unit[];
  /** How many of the seat's units are not the start's: they stay where they are whatever the start's
   *  edits do. */
  readonly outside: number;
}

/** The first headquarters of `seat` in the script's order; undefined for a seat without one. */
export function headquartersOf(
  units: readonly Unit[],
  seat: Seat,
  isHeadquarters: HeadquartersTest,
): Building | undefined {
  return units.find(
    (unit): unit is Building =>
      unit.seat === seat && unit.kind === 'building' && isHeadquarters(unit.house, unit.level),
  );
}

/**
 * The start of `seat` (PLAN.md M5-02a, the owner's ruling): its first headquarters and the seat's units
 * round it that a start's edits may move, replace or copy, so they never empty a group nor leave a line
 * naming a unit that is gone. Null for a seat without a headquarters, which has no start to move or to
 * give another kit. `width` and `height` are the lattice's nodes.
 */
export function startOf(
  script: ScriptDocument,
  seat: Seat,
  isHeadquarters: HeadquartersTest,
  width: number,
  height: number,
): Start | null {
  const headquarters = headquartersOf(script.units, seat, isHeadquarters);
  if (headquarters === undefined) return null;
  const around = nodesWithin(headquarters, START_SURROUNDINGS_HEXES, width, height);
  const named = namedUnits(script);
  const own = script.units.filter((unit) => unit.seat === seat);
  const units = own.filter(
    (unit) =>
      unit === headquarters ||
      (groupOf(unit) === undefined && !named.has(unit.id) && around.has(unit.hy * width + unit.hx)),
  );
  return {
    headquarters,
    units: [headquarters, ...units.filter((unit) => unit !== headquarters)],
    outside: own.length - units.length,
  };
}

/** The kit's people of `tribe` for a start on `anchor`, each to stand on the free ground nearest it. */
function kitPeople(kit: Kit, seat: Seat, tribe: string, anchor: StartNode): WantedUnit[] {
  return kit.people.map(({ job, gathers }) => ({
    unit: { kind: 'person' as const, seat, tribe, job, ...(gathers === undefined ? {} : { gathers }) },
    at: anchor,
  }));
}

const stockField = (stock: readonly KitStock[]): { stock?: Stock } =>
  stock.length === 0 ? {} : { stock: stock.map(({ good, count }) => ({ good, count })) };

const tribeOf = (script: ScriptDocument, seat: Seat) =>
  script.seats.find((entry) => entry.seat === seat)?.tribe;

/**
 * `script` with a start of `kit` for `seat` on `anchor`: the kit's headquarters there with the kit's
 * stock, which must stand on that node, then its people in rings round it. The seat's other units stay.
 * Null for a seat whose tribe has no headquarters.
 */
export function placeStart(
  script: ScriptDocument,
  seat: Seat,
  kit: KitId,
  houses: HouseOf,
  anchor: StartNode,
  ground: StartGround,
): StartChange | null {
  const tribe = tribeOf(script, seat);
  const headquarters = tribe === undefined ? undefined : houses.headquarters(tribe);
  if (tribe === undefined || headquarters === undefined) return null;
  const units: WantedUnit[] = [
    { unit: { kind: 'building', seat, ...headquarters, ...stockField(KITS[kit].stock) }, at: anchor },
    ...kitPeople(KITS[kit], seat, tribe, anchor),
  ];
  return replaceUnits(script, new Set(), units, ground, { exactFirst: true });
}

/**
 * `script` with the units of `seat`'s start moved as its headquarters moves to `anchor`, which it must
 * stand on, the start's other buildings before the rest, each on its moved node or the nearest the ground
 * lets it; refused when a moved node lies off the map. Null for a seat without a start.
 */
export function moveStart(
  script: ScriptDocument,
  seat: Seat,
  anchor: StartNode,
  ground: StartGround,
  isHeadquarters: HeadquartersTest,
): StartChange | null {
  const start = startOf(script, seat, isHeadquarters, ground.width, ground.height);
  if (start === null) return null;
  const { headquarters } = start;
  const rest = start.units.slice(1);
  const order = [
    headquarters,
    ...rest.filter((unit) => unit.kind === 'building'),
    ...rest.filter((unit) => unit.kind !== 'building'),
  ];
  const targets = order.map((unit) => shiftedNode(unit, headquarters, anchor));
  // A unit is never moved to the edge of the map in place of a node past it.
  const onMap = ({ hx, hy }: StartNode) => hx >= 0 && hy >= 0 && hx < ground.width && hy < ground.height;
  if (!targets.every(onMap)) return { refused: 'edge' };
  const leaving = new Set(order);
  const standing = script.units.filter((unit) => !leaving.has(unit));
  const placing = placeShapes(
    ground,
    order.map((unit) => ({
      shape: shapeOf(unit, ground, unit),
      at: shiftedNode(unit, headquarters, anchor),
    })),
    // Every unit of the start moves with it: what stands is no one's to push.
    standingOf(standing, ground, new Set()),
    true,
  );
  if ('unplaced' in placing) return placementRefusal(placing, standing);
  const moved = new Map(order.map((unit, at) => [unit, placing.nodes[at] ?? unit]));
  const placed: Unit[] = [];
  const shifted = script.units.map((unit) => {
    const node = moved.get(unit);
    if (node === undefined || (node.hx === unit.hx && node.hy === unit.hy)) return unit;
    const next = { ...unit, hx: node.hx, hy: node.hy };
    placed.push(next);
    return next;
  });
  const shoved = withPushed(shifted, standing, placing.pushed);
  placed.push(...shoved.moved);
  const next = shoved.units;
  return placed.length === 0 ? { script, placed } : { script: { ...script, units: next }, placed };
}

/** The ids of the start's units. */
export const idsOf = (start: Start): Set<string> => new Set(start.units.map((unit) => unit.id));

/** The start's buildings and people but its headquarters: what a kit replaces. */
const replaced = (start: Start): Set<string> =>
  new Set(
    start.units
      .slice(1)
      .filter((unit) => unit.kind === 'building' || unit.kind === 'person')
      .map((unit) => unit.id),
  );

/**
 * `script` with the people, buildings and stock of `seat`'s start those of `kit`: its headquarters stays
 * on its node with the kit's stock, the start's other buildings and people go and the kit's people stand
 * in rings round it. The seat's units outside the start, and the start's vehicles, animals and signposts,
 * stay. Null for a seat without a start.
 */
export function setKit(
  script: ScriptDocument,
  seat: Seat,
  kit: KitId,
  ground: StartGround,
  isHeadquarters: HeadquartersTest,
): StartChange | null {
  const start = startOf(script, seat, isHeadquarters, ground.width, ground.height);
  const tribe = tribeOf(script, seat);
  if (start === null || tribe === undefined) return null;
  const stocked = withStock(script, start.headquarters.id, KITS[kit].stock);
  return replaceUnits(
    stocked,
    replaced(start),
    kitPeople(KITS[kit], seat, tribe, start.headquarters),
    ground,
    {
      start: idsOf(start),
    },
  );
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
 * seat's tribe stand on the free ground nearest its headquarters. Null for a seat without a start.
 */
export function setPeople(
  script: ScriptDocument,
  seat: Seat,
  job: string,
  count: number,
  ground: StartGround,
  isHeadquarters: HeadquartersTest,
): StartChange | null {
  const start = startOf(script, seat, isHeadquarters, ground.width, ground.height);
  const tribe = tribeOf(script, seat);
  if (start === null || tribe === undefined) return null;
  const held = start.units.filter((unit) => unit.kind === 'person' && unit.job === job);
  if (count <= held.length) {
    return { script: withoutUnits(script, new Set(held.slice(count).map((unit) => unit.id))), placed: [] };
  }
  const person: NewUnit = { kind: 'person', seat, tribe, job };
  const added = Array.from({ length: count - held.length }, () => ({ unit: person, at: start.headquarters }));
  return replaceUnits(script, new Set(), added, ground, { start: idsOf(start) });
}

/** `script` with a building of record `house` at `level` in `seat`'s start, on the free ground nearest
 *  its headquarters. Null for a seat without a start. */
export function addBuilding(
  script: ScriptDocument,
  seat: Seat,
  house: string,
  level: number,
  ground: StartGround,
  isHeadquarters: HeadquartersTest,
): StartChange | null {
  const start = startOf(script, seat, isHeadquarters, ground.width, ground.height);
  if (start === null) return null;
  return replaceUnits(
    script,
    new Set(),
    [{ unit: { kind: 'building', seat, house, level }, at: start.headquarters }],
    ground,
    { start: idsOf(start) },
  );
}

/**
 * The kit whose people, buildings and stock `start` holds: its headquarters alone with the kit's stock
 * and the kit's people by trade and gathered good, wherever they stand. Null for a start changed by hand.
 */
export function kitOf(start: Start): KitId | null {
  if (start.units.some((unit) => unit.kind === 'building' && unit !== start.headquarters)) return null;
  const people = start.units.flatMap((unit) =>
    unit.kind === 'person' ? [`${unit.job}:${unit.gathers ?? ''}`] : [],
  );
  const stock = (rows: readonly KitStock[]) =>
    rows
      .map(({ good, count }) => `${good}:${count}`)
      .sort()
      .join();
  const held = stock(start.headquarters.stock ?? []);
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
