import type { ContentSet } from '@open-northland/data';
import { Building } from '../../../components/index.js';
import { contentIndex } from '../../../core/content-index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { isBuilt } from '../../ai-shared/seat-roster.js';
import type { SystemContext } from '../../context.js';
import { ownedRoadSites } from '../../roads/site-index.js';
import { roadConstructionBill } from '../../roads/sites.js';
import { type BillTables, billTablesOf, type SeatStock } from '../../stores/index.js';
import {
  BUILD_ORDER_LOOKAHEAD_ENTRIES,
  type BuildOrder,
  MAX_ACTIVE_CONSTRUCTION_SITES,
  orderSteps,
} from '../build-order/index.js';
import { homeTiersOf } from '../build-order/steps/housing.js';
import { sitesShortfalls } from '../build-order/supply/upgrade-supply.js';
import { type GamePhase, gamePhase, HOARD_UNITS_BY_PHASE } from '../game-phase.js';
import { homeStockOf } from '../home-stock.js';
import { COLLECTED_GOOD_IDS } from './collectors/index.js';
import { plannedOperators } from './staffing-rows.js';

/** A managed good's stock lines, in units of the seat's stock beyond what its sites still lack. */
export interface SupplyLines {
  /** What one site takes of the good: its largest bill line in the build order, else its widest
   *  consuming shelf, else one. */
  readonly unit: number;
  readonly short: number;
  readonly comfort: number;
  readonly glut: number;
}

/** One of a good's {@link SupplyLines}, ascending. */
export type SupplyLine = 'short' | 'comfort' | 'glut';

/**
 * The goods the seat's own workshops pass between themselves whose makers' crews and seats the supply lines
 * size, by stable content ids (authored): the farm's grain and the mill's flour. The list is authored
 * rather than every intermediate good, because a managed good's lines hire and release its makers; that
 * suits a chain whose consumers' shelves measure its use, not goods such as mead or shoes that settlers
 * draw at their own pace, nor the crockery, which the top pottery's first potter makes without a cap
 * (`craft.ts`). A stocked product's consumers, not the sites, size it, so it hoards no more with the game
 * phase.
 */
const STOCKED_PRODUCT_GOOD_IDS: readonly string[] = ['wheat', 'flour'];

/** The unit of a good no bill takes and no workshop shelves. */
const FALLBACK_SUPPLY_UNIT = 1;

/** Per bill tables, per build order, per game phase: the lines of every managed good, by good type. */
const linesCache = new WeakMap<
  BillTables,
  WeakMap<BuildOrder, Map<GamePhase, ReadonlyMap<number, SupplyLines>>>
>();

/**
 * The supply lines in `phase` of every good the build order's bills take, the collected goods, its
 * collector goods and the {@link STOCKED_PRODUCT_GOOD_IDS} (authored approximation). A unit is the good's
 * largest bill line, or for a stocked product the larger of that and its widest consuming shelf. Short
 * covers {@link MAX_ACTIVE_CONSTRUCTION_SITES} sites of the unit, comfort adds the larger of the unit and a
 * consuming workshop's input shelf, and glut adds {@link HOARD_UNITS_BY_PHASE} units per
 * {@link BUILD_ORDER_LOOKAHEAD_ENTRIES} entry on top, a stocked product the opening's in every phase.
 * `bills` are the bills the match charges, the content's own unless a cost factor scales them.
 */
export function supplyLines(
  content: ContentSet,
  order: BuildOrder,
  phase: GamePhase,
  bills: BillTables = contentIndex(content),
): ReadonlyMap<number, SupplyLines> {
  let byOrder = linesCache.get(bills);
  if (byOrder === undefined) {
    byOrder = new WeakMap();
    linesCache.set(bills, byOrder);
  }
  let byPhase = byOrder.get(order);
  if (byPhase === undefined) {
    byPhase = new Map();
    byOrder.set(order, byPhase);
  }
  let lines = byPhase.get(phase);
  if (lines === undefined) {
    lines = deriveLines(content, bills, order, phase);
    byPhase.set(phase, lines);
  }
  return lines;
}

function deriveLines(
  content: ContentSet,
  bills: BillTables,
  order: BuildOrder,
  phase: GamePhase,
): ReadonlyMap<number, SupplyLines> {
  const index = contentIndex(content);
  const managed = new Set<number>();
  for (const id of [...COLLECTED_GOOD_IDS, ...STOCKED_PRODUCT_GOOD_IDS])
    addKnown(managed, index.goodTypeBySlug.get(id));
  const named = new Set<number>();
  for (const entry of orderSteps(order)) {
    if (entry.kind === 'collector') addKnown(managed, index.goodTypeBySlug.get(entry.good));
    else if (entry.kind === 'housing') for (const tier of homeTiersOf(content, entry)) named.add(tier);
    else addKnown(named, index.buildingTypeBySlug.get(entry.building));
  }
  // A placement charges the merged bill of the whole tier chain, so that is the bill a unit measures.
  const billUnit = new Map<number, number>();
  const shelf = new Map<number, number>();
  for (const typeId of named) {
    for (const line of bills.constructionBillByBuilding.get(typeId) ?? []) {
      raiseTo(billUnit, line.goodType, line.amount);
      managed.add(line.goodType);
    }
    const capacities = index.stockSlotCapacityByBuilding.get(typeId);
    for (const input of index.mergedRecipeByBuilding.get(typeId)?.inputs ?? []) {
      raiseTo(shelf, input.goodType, capacities?.get(input.goodType) ?? 0);
    }
  }
  const stocked = new Set<number>();
  for (const id of STOCKED_PRODUCT_GOOD_IDS) addKnown(stocked, index.goodTypeBySlug.get(id));
  const lines = new Map<number, SupplyLines>();
  for (const good of managed) {
    const shelved = shelf.get(good) ?? 0;
    // A stocked product is measured by the shelf its consumers draw it from, whatever small bill lines
    // also take it: a crew sized by a two-grain bill would rest before the mill's shelf was full.
    const unit = stocked.has(good)
      ? Math.max(billUnit.get(good) ?? 0, shelved, FALLBACK_SUPPLY_UNIT)
      : (billUnit.get(good) ?? Math.max(shelved, FALLBACK_SUPPLY_UNIT));
    const short = MAX_ACTIVE_CONSTRUCTION_SITES * unit;
    const comfort = short + Math.max(unit, shelved);
    const hoard = HOARD_UNITS_BY_PHASE[stocked.has(good) ? 'opening' : phase];
    lines.set(good, { unit, short, comfort, glut: comfort + BUILD_ORDER_LOOKAHEAD_ENTRIES * unit * hoard });
  }
  return lines;
}

function addKnown(set: Set<number>, typeId: number | undefined): void {
  if (typeId !== undefined) set.add(typeId);
}

function raiseTo(map: Map<number, number>, key: number, value: number): void {
  map.set(key, Math.max(map.get(key) ?? 0, value));
}

/**
 * Add what the seat's road sites still lack to `owed`: each unstocked one's whole bill. A finished site
 * also paves its unclaimed neighbours, so this is an upper bound (authored): the gatherers it hires dig
 * the stone the road run will draw next.
 */
function addRoadSiteShortfall(
  world: World,
  ctx: SystemContext,
  player: number,
  owed: Map<number, number>,
): void {
  if (ctx.terrain === undefined) return;
  let unstocked = 0;
  for (const site of ownedRoadSites(world, ctx.terrain, player).values()) if (!site.stocked) unstocked++;
  if (unstocked === 0) return;
  for (const line of roadConstructionBill(world, ctx.content)) {
    owed.set(line.goodType, (owed.get(line.goodType) ?? 0) + unstocked * line.amount);
  }
}

/**
 * One seat's supply this decision: each managed good's surplus (its {@link SeatStock} units minus what
 * the building and road sites still lack) against its {@link SupplyLines} in the decision's game phase.
 * The stock is the summary bar's figure, so the bot and the player read the same number. An unmanaged
 * good is never short.
 */
export class SeatSupply {
  private consumers: ReadonlyMap<number, number> | undefined;

  private constructor(
    private readonly world: World,
    private readonly ctx: SystemContext,
    private readonly owned: readonly Entity[],
    private readonly stock: SeatStock,
    private readonly linesByGood: ReadonlyMap<number, SupplyLines>,
    private readonly surplusByGood: ReadonlyMap<number, number>,
  ) {}

  static of(
    world: World,
    ctx: SystemContext,
    player: number,
    owned: readonly Entity[],
    order: BuildOrder,
  ): SeatSupply {
    const lines = supplyLines(ctx.content, order, gamePhase(ctx.tick), billTablesOf(world, ctx.content));
    const owed = sitesShortfalls(world, ctx, owned);
    addRoadSiteShortfall(world, ctx, player, owed);
    const stock = homeStockOf(world, ctx, player);
    const surplus = new Map<number, number>();
    for (const good of lines.keys()) surplus.set(good, stock.units(good) - (owed.get(good) ?? 0));
    return new SeatSupply(world, ctx, owned, stock, lines, surplus);
  }

  /** The seat's units of any good, managed or not, the sites' needs not deducted. */
  units(good: number): number {
    return this.stock.units(good);
  }

  /** Whether the seat holds more than `units` of the good. */
  exceeds(good: number, units: number): boolean {
    return this.stock.exceeds(good, units);
  }

  lines(good: number): SupplyLines | undefined {
    return this.linesByGood.get(good);
  }

  surplus(good: number): number | undefined {
    return this.surplusByGood.get(good);
  }

  /** Whether the good's surplus lies under `line`; false for an unmanaged good. */
  isUnder(good: number, line: SupplyLine): boolean {
    const lines = this.linesByGood.get(good);
    const surplus = this.surplusByGood.get(good);
    return lines !== undefined && surplus !== undefined && surplus < lines[line];
  }

  /** Whether the good is under the line its lever reads: comfort while `engaged`, so a lever that pulled
   *  at the short line holds until comfort, and short otherwise. */
  isShort(good: number, engaged: boolean): boolean {
    return this.isUnder(good, engaged ? 'comfort' : 'short');
  }

  /** The units the good lacks to its comfort line, 0 at or above it; 0 for an unmanaged good. */
  lackToComfort(good: number): number {
    const lines = this.linesByGood.get(good);
    const surplus = this.surplusByGood.get(good);
    return lines === undefined || surplus === undefined ? 0 : Math.max(0, lines.comfort - surplus);
  }

  atGlut(good: number): boolean {
    return this.lines(good) !== undefined && !this.isUnder(good, 'glut');
  }

  /** The planned operators of the seat's built workshops whose recipes consume the good. */
  plannedConsumers(good: number): number {
    this.consumers ??= this.countPlannedConsumers();
    return this.consumers.get(good) ?? 0;
  }

  private countPlannedConsumers(): ReadonlyMap<number, number> {
    const index = contentIndex(this.ctx.content);
    const consumers = new Map<number, number>();
    for (let i = 0; i < this.owned.length; i++) {
      const e = this.owned[i] as Entity;
      if (!isBuilt(this.world, e)) continue;
      const typeId = this.world.get(e, Building).buildingType;
      const inputs = index.mergedRecipeByBuilding.get(typeId)?.inputs;
      const type = index.buildings.get(typeId);
      if (inputs === undefined || type === undefined) continue;
      const operators = plannedOperators(this.ctx, type);
      for (let j = 0; j < inputs.length; j++) {
        const input = inputs[j];
        if (input === undefined) continue;
        consumers.set(input.goodType, (consumers.get(input.goodType) ?? 0) + operators);
      }
    }
    return consumers;
  }
}
