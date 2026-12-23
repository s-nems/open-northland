import { BUILDING_KIND, type ContentSet } from '@open-northland/data';
import {
  Building,
  DeliveryFlag,
  GroundDrop,
  Palisade,
  Position,
  RoadSite,
  Stockpile,
  storageCapacityFactor,
  UnlimitedStock,
} from '../../components/index.js';
import { contentIndex } from '../../core/content-index.js';
import { ONE } from '../../core/fixed.js';
import type { Entity, World } from '../../ecs/world.js';
import type { ContentContext } from '../context.js';
import { exportedGoodForm } from '../readviews/food.js';
import { constructionBillOf } from './construction.js';
import { batchInputFloor } from './recipe-cost.js';

/** What a position-less fixture store advertises, so a mapless fixture still accepts deposits. */
const UNCAPPED_CAPACITY = Number.MAX_SAFE_INTEGER;

/**
 * The most units of one good a loose ground heap can hold on one tile. Source basis: extracted - every
 * good-pile `[GfxLandscape]` record declares `LogicMaximumValency 5`, uniform across all 43 good-pile rows
 * in `ir.json`'s `landscapeGfx[].maxValency`, matching the `ls_goods.bmd` art's 5 fill states per good.
 */
export const MAX_GROUND_STACK = 5;

/** The per-good ceiling of a finished building its map leaves without a stock limit: finite, so sums of
 *  room and authored fills stay exact, and far past what a map's economy moves. */
export const UNLIMITED_STOCK_CAPACITY = 100_000;

/**
 * The total per-good ceiling of a store's stockpile, not the room left: callers subtract what is on hand.
 * A vehicle is no `Stockpile` store; its hold is `VehicleStock`, served by the vehicle systems.
 */
export function stockCapacity(world: World, ctx: ContentContext, store: Entity, goodType: number): number {
  const building = world.tryGet(store, Building);
  if (building !== undefined) {
    const type = contentIndex(ctx.content).buildings.get(building.buildingType);
    if (type === undefined) return 0;
    if (building.built < ONE) {
      // Construction site: the ceiling is that good's line in the bill, cumulative from-scratch or the
      // upgrade difference; any other good is refused.
      for (const line of constructionBillOf(world, ctx, store)) {
        if (line.goodType === goodType) return line.amount;
      }
      return 0;
    }
    const slot = contentIndex(ctx.content).stockSlotCapacityByBuilding.get(type.typeId)?.get(goodType) ?? 0;
    if (slot > 0 && world.has(store, UnlimitedStock)) return UNLIMITED_STOCK_CAPACITY;
    const room = slot * slotCapacityFactor(type, storageCapacityFactor(world));
    // A slot holds at least one batch however dear the production cost makes it.
    return slot > 0 ? Math.max(room, batchInputFloor(world, ctx.content, type.typeId, goodType)) : room;
  }
  if (world.has(store, Palisade) || world.has(store, RoadSite)) {
    // A wall or road site takes its bill, and a bill may name more than one good.
    for (const line of constructionBillOf(world, ctx, store)) {
      if (line.goodType === goodType) return line.amount;
    }
    return 0;
  }
  const stock = world.tryGet(store, Stockpile);
  if (stock !== undefined && world.has(store, Position)) {
    // Deliberately broader than isYardHeap: the ground clamp applies to every building-less pile,
    // including a flag pile or an uncollected trunk that no sink scan would pick.
    const held = lowestStockedGood(stock);
    if (held !== null && held !== goodType) return 0; // a ground heap never mixes goods
    return MAX_GROUND_STACK;
  }
  return UNCAPPED_CAPACITY;
}

/** What a finished building type's declared stock slots are multiplied by under a world's storage factor
 *  (`StorageRules`): that factor for a storage building, 1 for any other. */
export function slotCapacityFactor(
  building: Pick<ContentSet['buildings'][number], 'kind'>,
  storageFactor: number,
): number {
  return building.kind === BUILDING_KIND.storage ? storageFactor : 1;
}

/** The goods of a building type's slot table with room for at least one unit, kept per content table:
 *  every stock write of a store asks for them again. */
const positiveSlots = new WeakMap<ReadonlyMap<number, number>, readonly number[]>();

function positiveSlotGoods(slots: ReadonlyMap<number, number>): readonly number[] {
  let goods = positiveSlots.get(slots);
  if (goods === undefined) {
    goods = [...slots.keys()].filter((good) => (slots.get(good) ?? 0) > 0);
    positiveSlots.set(slots, goods);
  }
  return goods;
}

/** The goods {@link stockCapacity} gives `store` a nonzero ceiling for, branch for branch: every content
 *  good where it caps none out (an empty ground heap, a position-less fixture store). */
export function slottedGoods(world: World, ctx: ContentContext, store: Entity): Iterable<number> {
  const index = contentIndex(ctx.content);
  const building = world.tryGet(store, Building);
  if (building !== undefined) {
    const type = index.buildings.get(building.buildingType);
    if (type === undefined) return NO_GOODS;
    if (building.built < ONE) {
      return constructionBillOf(world, ctx, store)
        .filter((line) => line.amount > 0)
        .map((line) => line.goodType);
    }
    const slots = index.stockSlotCapacityByBuilding.get(type.typeId);
    return slots === undefined ? NO_GOODS : positiveSlotGoods(slots);
  }
  if (world.has(store, Palisade) || world.has(store, RoadSite)) {
    return constructionBillOf(world, ctx, store)
      .filter((line) => line.amount > 0)
      .map((line) => line.goodType);
  }
  const stock = world.tryGet(store, Stockpile);
  if (stock !== undefined && world.has(store, Position)) {
    const held = lowestStockedGood(stock);
    if (held !== null) return [held];
  }
  return index.goods.keys();
}

const NO_GOODS: readonly number[] = [];

/**
 * The slot `store` would shelve a delivered unit of `goodType` in: the good's own where the store type
 * declares one, else its edible form's ({@link exportedGoodForm}), so a larder with no raw dish slot banks
 * the hunter's meat as food. Capacity 0 is a refusal.
 */
export function bankedSlot(
  world: World,
  ctx: ContentContext,
  store: Entity,
  goodType: number,
): { readonly goodType: number; readonly capacity: number } {
  const raw = stockCapacity(world, ctx, store, goodType);
  if (raw > 0) return { goodType, capacity: raw };
  const edible = exportedGoodForm(ctx, goodType);
  if (edible === goodType) return { goodType, capacity: 0 };
  const converted = stockCapacity(world, ctx, store, edible);
  return converted > 0 ? { goodType: edible, capacity: converted } : { goodType, capacity: 0 };
}

/** The lowest-id good a stockpile holds at least one unit of and `accepts` admits, or null. A min over the
 *  map keys, so the pick stays canonical regardless of insertion order. Walks `keys()` plus `get`:
 *  destructured entries allocate a pair per stock line, and pile and store scans call this per candidate. */
export function lowestStockedGood(
  stock: { amounts: ReadonlyMap<number, number> },
  accepts?: (goodType: number) => boolean,
): number | null {
  const { amounts } = stock;
  let lowest: number | null = null;
  for (const goodType of amounts.keys()) {
    if (lowest !== null && goodType >= lowest) continue;
    if ((amounts.get(goodType) ?? 0) > 0 && (accepts === undefined || accepts(goodType))) lowest = goodType;
  }
  return lowest;
}

/** Whether `e` is a heap lying on the ground: a positioned stockpile that is neither a building store nor a
 *  wall's construction stock, whatever marker it carries. A vehicle's hold is `VehicleStock`, never a
 *  `Stockpile`, so none is ever a pile. */
export function isLoosePile(world: World, e: Entity): boolean {
  return (
    world.has(e, Stockpile) &&
    world.has(e, Position) &&
    !world.has(e, Building) &&
    !world.has(e, Palisade) &&
    !world.has(e, RoadSite)
  );
}

/** Whether `e` is a loose gatherer-yard heap: a {@link isLoosePile} that is neither an uncollected trunk
 *  nor a delivery-flag marker. */
export function isYardHeap(world: World, e: Entity): boolean {
  return isLoosePile(world, e) && !world.has(e, GroundDrop) && !world.has(e, DeliveryFlag);
}
