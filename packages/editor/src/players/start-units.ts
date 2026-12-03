import type { MapNode, PersonIdentity, Seat } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import type { BuildingHouse } from '../objects/building-house.js';
import { identityOf } from '../objects/played.js';
import { shiftBetween, shiftedNode } from '../objects/selection.js';
import { KIT_IDS, KITS, type Kit, type KitId, type KitStock, START_SURROUNDINGS_HEXES } from './kits.js';
import { nodesWithin, placeShapes, type StartGround } from './placing.js';
import type { HeadquartersTest } from './starts.js';
import { groupOf, withoutUnitsAndTrades } from './unit-removal.js';
import {
  namedUnits,
  placementRefusal,
  replaceUnits,
  type StartChange,
  shapeOf,
  standingOf,
  type WantedUnit,
  withPushed,
} from './units.js';

type Unit = ScriptDocument['units'][number];
type Building = Extract<Unit, { kind: 'building' }>;
type Vehicle = Extract<Unit, { kind: 'vehicle' }>;
type Stock = NonNullable<Building['stock']>;

/** What a building's house is for a tribe. */
export interface HouseOf {
  /** The headquarters a start of `tribe` stands as; undefined for a tribe with none. */
  headquarters(tribe: string): BuildingHouse | undefined;
  /** The house `tribe` raises the building of `house` as, the house itself where every nation shares
   *  it; undefined for one the tribe has not. */
  forTribe(house: BuildingHouse, tribe: string): BuildingHouse | undefined;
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
    (unit): unit is Building => unit.seat === seat && unit.kind === 'building' && isHeadquarters(unit),
  );
}

/**
 * The start of `seat`: its first headquarters and the seat's units round it that a start's edits may
 * move, replace or copy, so they never empty a group nor leave a line naming a unit that is gone. Null
 * for a seat without a headquarters, which has no start to move or to give another kit. `width` and
 * `height` are the lattice's nodes.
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

/** The kit's people for a start of `seat` on `anchor`, of the seat's own people, each to stand on the
 *  free ground nearest it. */
function kitPeople(kit: Kit, seat: Seat, anchor: MapNode): WantedUnit[] {
  return kit.people.map(({ identity, gathers }) => {
    const { weapon, ...who } = identity;
    return {
      unit: {
        kind: 'person' as const,
        seat,
        ...who,
        ...(gathers === undefined ? {} : { gathers }),
        ...(weapon === undefined ? {} : { equipment: { weapon } }),
      },
      at: anchor,
    };
  });
}

/** What tells the people of a kit apart: who each is, and the good he gathers. */
const kitKey = (identity: PersonIdentity | undefined, gathers: string | undefined): string => {
  const { profession, hero, stage, sex, weapon } = identity ?? {};
  return [profession, hero, stage, sex, weapon, gathers].map((part) => part ?? '').join(':');
};

const stockField = (stock: readonly KitStock[]): { stock?: Stock } =>
  stock.length === 0 ? {} : { stock: stock.map(({ good, amount }) => ({ good, amount })) };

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
  anchor: MapNode,
  ground: StartGround,
): StartChange | null {
  const tribe = tribeOf(script, seat);
  const headquarters = tribe === undefined ? undefined : houses.headquarters(tribe);
  if (tribe === undefined || headquarters === undefined) return null;
  const units: WantedUnit[] = [
    { unit: { kind: 'building', seat, ...headquarters, ...stockField(KITS[kit].stock) }, at: anchor },
    ...kitPeople(KITS[kit], seat, anchor),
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
  anchor: MapNode,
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
  const shift = shiftBetween(headquarters, anchor);
  const targets = order.map((unit) => shiftedNode(unit.hx, unit.hy, shift));
  // A unit is never moved to the edge of the map in place of a node past it.
  const onMap = ({ hx, hy }: MapNode) => hx >= 0 && hy >= 0 && hx < ground.width && hy < ground.height;
  if (!targets.every(onMap)) return { refused: 'edge' };
  const leaving = new Set(order);
  const standing = script.units.filter((unit) => !leaving.has(unit));
  const placing = placeShapes(
    ground,
    order.map((unit) => ({
      shape: shapeOf(unit, ground, unit),
      at: shiftedNode(unit.hx, unit.hy, shift),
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
      .filter(isReplaced)
      .map((unit) => unit.id),
  );

/** Whether a start's change of kit, and a copy over it, takes `unit` away: a building, a person or a
 *  monster. */
export const isReplaced = (unit: Unit): boolean =>
  unit.kind === 'building' || unit.kind === 'person' || unit.kind === 'monster';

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
  return replaceUnits(stocked, replaced(start), kitPeople(KITS[kit], seat, start.headquarters), ground, {
    start: idsOf(start),
  });
}

/** The headquarters of `seat`, in the script's order. */
export function seatHeadquarters(
  units: readonly Unit[],
  seat: Seat,
  isHeadquarters: HeadquartersTest,
): readonly Building[] {
  return units.filter(
    (unit): unit is Building => unit.seat === seat && unit.kind === 'building' && isHeadquarters(unit),
  );
}

/**
 * `script` without every headquarters of `seat`, their stock with them, and without what names them, as
 * Obiekty removes a building: the seat then starts with the units it owns on the map, which all stay.
 */
export function removeStart(
  script: ScriptDocument,
  seat: Seat,
  isHeadquarters: HeadquartersTest,
): ScriptDocument {
  const ids = new Set(seatHeadquarters(script.units, seat, isHeadquarters).map((unit) => unit.id));
  return withoutUnitsAndTrades(script, ids);
}

/** `script` with the stock of building or vehicle `id` set to `stock`, rows of no goods left out. */
export function withStock(script: ScriptDocument, id: string, stock: readonly KitStock[]): ScriptDocument {
  return {
    ...script,
    units: script.units.map((unit) => {
      if (unit.id !== id || (unit.kind !== 'building' && unit.kind !== 'vehicle')) return unit;
      const { stock: _, ...rest } = unit;
      return { ...rest, ...stockField(stock.filter((row) => row.amount > 0)) };
    }),
  };
}

/** `script` with `amount` of `good` in the stock of building `id` or the cargo of vehicle `id`; 0 takes the
 *  good out. */
export function setStock(script: ScriptDocument, id: string, good: string, amount: number): ScriptDocument {
  const holder = script.units.find(
    (unit): unit is Building | Vehicle =>
      unit.id === id && (unit.kind === 'building' || unit.kind === 'vehicle'),
  );
  if (holder === undefined) return script;
  const rows = holder.stock ?? [];
  const held = rows.find((row) => row.good === good);
  if ((held?.amount ?? 0) === amount) return script;
  const next =
    held === undefined
      ? [...rows, { good, amount }]
      : rows.map((row) => (row === held ? { good, amount } : row)).filter((row) => row.amount > 0);
  return withStock(script, id, next);
}

/**
 * The kit whose people, buildings and stock `start` holds: its headquarters alone with the kit's stock
 * and the kit's people by trade and gathered good, wherever they stand. Null for a start changed by hand.
 */
export function kitOf(start: Start): KitId | null {
  const beyondKit = (unit: Unit): boolean =>
    unit.kind === 'monster' || (unit.kind === 'building' && unit !== start.headquarters);
  if (start.units.some(beyondKit)) return null;
  const people = start.units.flatMap((unit) =>
    unit.kind === 'person' ? [kitKey(identityOf(unit), unit.gathers)] : [],
  );
  const stock = (rows: readonly KitStock[]) =>
    rows
      .map(({ good, amount }) => `${good}:${amount}`)
      .sort()
      .join();
  const held = stock(start.headquarters.stock ?? []);
  const shown = people.sort().join();
  return (
    KIT_IDS.find(
      (id) =>
        stock(KITS[id].stock) === held &&
        KITS[id].people
          .map(({ identity, gathers }) => kitKey(identity, gathers))
          .sort()
          .join() === shown,
    ) ?? null
  );
}
