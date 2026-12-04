import { type DeepReadonly, defineComponent, type Entity, type World } from '../../ecs/world.js';
import type { WorkClock } from '../work-clock.js';

/** One in-flight production batch of a {@link Production} workplace. Its {@link WorkClock} counts the
 *  ticks an operator worked it, and it completes on the exact `workClockTicks >= duration`. */
export interface ProductionCycle extends WorkClock {
  /** Ticks this cycle takes at its starting operator's pace, snapshotted at cycle start; >= 1. */
  duration: number;
  /** Ticks of the craft clip's clock the cycle spans, when the operator's pace made them differ from
   *  `duration`: the clip's need events then ride that scaled clock. */
  clipTicks?: number | undefined;
  /** How many times the batch plays `duration` before it completes, from the work slowdown rule; absent
   *  for once. */
  plays?: number | undefined;
  /** The plays already finished; absent before the first. */
  played?: number | undefined;
  /** The product this batch crafts - the key of the building type's per-product recipe (its first output's
   *  goodType), snapshotted at cycle start like `duration`. */
  goodType: number;
  /** The operator that alone works the batch, so a colleague crafting another product does not take it
   *  over: the one whose rotation started it, or the colleague that took it over once that operator
   *  stopped working here or may not craft it now. null for an unstaffed workplace's anonymous batch.
   *  Approximation: the original takes the inputs only as a craft completes, so an interrupted craft
   *  lapses for nobody to continue; inputs here are paid at the start and the batch waits for its owner. */
  operator: Entity | null;
}

/**
 * The in-progress production cycles on a workplace - one independent batch per operator working the craft,
 * so two millers grind two flours in parallel. Each operator on station advances its own oldest batch, else
 * one left open to it, so the batch of a worker away from the door simply waits. The component exists only
 * while at least one cycle runs.
 */
export const Production = defineComponent<{
  /** The independent in-flight batches, oldest first (advanced FIFO; completed ones are removed). */
  cycles: ProductionCycle[];
}>('Production', 'economy');

/** The largest finite production counter: units still to make of one product. Owner rule: the
 *  original's window stops at 10; a hundred lets a batch be ordered without babysitting the counter. */
export const PRODUCTION_COUNT_MAX = 100;
/** The counter value meaning "keep making this product": it never decrements. */
export const PRODUCTION_UNLIMITED = PRODUCTION_COUNT_MAX + 1;
/** One product's counter: `0` stopped, `1..PRODUCTION_COUNT_MAX` units still to make, or
 *  {@link PRODUCTION_UNLIMITED}. */
export type ProductionCount = number;

/**
 * A worker's production counters: how many more units it makes of each product of its craft workplace, or
 * harvests of each good its gathering trade takes, set by the `setProductionCount`, `setProductionGoods`
 * and `setGatherGood` commands. Original behavior: one counter per human and good it can produce, `0`
 * stopped, `1..10` units still to make, `11` unlimited, and "only this good" is that good unlimited with
 * every other one at `0`; here the finite top is {@link PRODUCTION_COUNT_MAX}. Dropped on a change of
 * trade and whenever a workplace binding is made or ended, since another post or trade offers a
 * different set of goods; a re-order into the same trade keeps them, and so does a move straight
 * between workplaces of one upgrade chain (`bindEmployment`).
 *
 * Craft: the rotation pool is every product whose counter is at least one, in the workplace's recipe order;
 * each started cycle takes the one at `cursor`, skipping a full output slot but waiting for missing inputs
 * before advancing past it. A finite counter decrements when the operator starts a cycle of that product,
 * and at `0` the product leaves the pool. Approximation: the original decrements on the finished unit.
 *
 * Gather: a good is harvested only while its counter is at least one, and a finite counter decrements by
 * each unit the gatherer's own stroke or catch lands. A gatherer ignores `cursor`.
 *
 * An absent component, or a good without an entry, reads as {@link PRODUCTION_UNLIMITED}. Original
 * behavior: a fresh craft hire makes its workplace's first product unlimited and every other product `0`
 * (`bindEmployment`). Authored: a fresh gatherer takes every good. Authored: the 1:1 alternation over
 * several live products is a design choice, since the original's per-worker product scheduling is unknown.
 */
export const ProductionCounters = defineComponent<{
  /** `[goodType, count]` for each good below {@link PRODUCTION_UNLIMITED}, ascending goodType; a good
   *  without an entry is unlimited. */
  counters: [goodType: number, count: ProductionCount][];
  /** Craft rotation position into the effective product list (`>= 0`; consumers take it modulo the list). */
  cursor: number;
  /** The tick this operator last started a batch, absent before its first; it ranks the crew's turns
   *  (`economy/production.ts`). */
  lastStart?: number | undefined;
}>('ProductionCounters', 'economy', { simOnlyFields: ['lastStart'] });

/** A read-only {@link ProductionCounters} value, as `World.get` and a snapshot hand it out. */
export type ProductionCountersView = DeepReadonly<NonNullable<(typeof ProductionCounters)['__value']>>;

/** The counter `selection` holds for `goodType`; no selection or no entry reads as unlimited. */
export function productionCountOf(
  selection: ProductionCountersView | undefined,
  goodType: number,
): ProductionCount {
  if (selection === undefined) return PRODUCTION_UNLIMITED;
  // Indexed, not destructured, which runs the iterator protocol per pair. The read-only view widens each
  // pair to an array, so the count reads as possibly absent.
  const { counters } = selection;
  for (let i = 0; i < counters.length; i++) {
    const pair = counters[i];
    if (pair !== undefined && pair[0] === goodType) return pair[1] ?? PRODUCTION_UNLIMITED;
  }
  return PRODUCTION_UNLIMITED;
}

/**
 * A workshop's vehicle yard searches that found no site, per yard house: until tick `until` its workers
 * skip that house's turn unsearched. Kept on the workshop so its crew searches once, not once each, and
 * per house so a ship with no water beside it does not hold up the catapult. Lapsed entries are shed
 * by the next plan of a worker there; a landscape edit clears the component outright.
 */
export const VehicleYardRefusals = defineComponent<{
  entries: readonly { readonly houseType: number; readonly until: number }[];
}>('VehicleYardRefusals', 'economy');

/**
 * A workplace's banked bonus output - the tenths past a whole unit of "an experienced baker bakes 2.5
 * bread per cycle". A remainder moves into the {@link Stockpile} as a whole unit the moment it reaches ten
 * tenths, so only whole units are ever visible to withdrawal (original behavior: the house keeps the
 * tenths). The component exists only while some remainder is non-zero.
 */
export const ProductionBonus = defineComponent<{
  /** goodType → the banked bonus output in tenths of a unit, below one whole unit. */
  remainders: Map<number, number>;
}>('ProductionBonus', 'economy');

/**
 * Finished production cycles per product on a workplace that carries this component; the production system
 * counts only where a reader opted the building in, so an uncounted workplace holds no extra state.
 */
export const CompletedCycles = defineComponent<{
  /** Product goodType -> cycles finished since the component was added. */
  byGood: Map<number, number>;
}>('CompletedCycles', 'economy');

/**
 * Set `entity`'s counter for `goodType`, keeping {@link ProductionCounters.counters} canonical: ascending,
 * with no entry for an unlimited good. Stamps the component when it is missing; an unchanged value writes
 * nothing.
 */
export function writeProductionCount(
  world: World,
  entity: Entity,
  goodType: number,
  count: ProductionCount,
): void {
  const selection = world.tryGet(entity, ProductionCounters);
  if (productionCountOf(selection, goodType) === count) return;
  if (selection === undefined) {
    world.add(entity, ProductionCounters, { counters: [[goodType, count]], cursor: 0 });
    return;
  }
  const counters = world.mut(entity, ProductionCounters).counters;
  const at = counters.findIndex(([good]) => good >= goodType);
  const entry = at < 0 ? undefined : counters[at];
  if (entry !== undefined && entry[0] === goodType) {
    if (count === PRODUCTION_UNLIMITED) counters.splice(at, 1);
    else entry[1] = count;
    return;
  }
  counters.splice(at < 0 ? counters.length : at, 0, [goodType, count]);
}

/**
 * Spend `units` of `entity`'s finite counter for `goodType`, flooring at `0`. An unlimited or absent
 * counter is left alone.
 */
export function spendProductionCount(world: World, entity: Entity, goodType: number, units: number): void {
  const count = productionCountOf(world.tryGet(entity, ProductionCounters), goodType);
  if (count <= 0 || count >= PRODUCTION_UNLIMITED) return;
  writeProductionCount(world, entity, goodType, Math.max(0, count - units));
}

/**
 * Make each of `goods` that `listed` names unlimited and every other one `0`, restarting the craft rotation
 * at its first product. Writes the canonical entries: one `0` per unlisted good, ascending.
 */
export function writeProductionGoods(
  world: World,
  entity: Entity,
  goods: Iterable<number>,
  listed: ReadonlySet<number>,
): void {
  const counters: [number, ProductionCount][] = [...goods]
    .filter((good) => !listed.has(good))
    .sort((a, b) => a - b)
    .map((good) => [good, 0]);
  if (!world.has(entity, ProductionCounters)) {
    world.add(entity, ProductionCounters, { counters, cursor: 0 });
    return;
  }
  const selection = world.mut(entity, ProductionCounters);
  selection.counters = counters;
  selection.cursor = 0;
}
