import {
  Age,
  Building,
  type BuildingTypeCount,
  Equipment,
  type EquipmentData,
  enemyBuildingsRazedByType,
  enemySoldiersKilledByKit,
  Female,
  GEAR_SLOT_UNITS,
  type HistoryTotal,
  type PlayerSample,
  playerCombatLedger,
  playerLedger,
  Residence,
  SettlerProgress,
  type SoldierKitCount,
  soldierKitKey,
  zeroHistoryTotals,
} from '../../components/index.js';
import { ONE } from '../../core/fixed.js';
import type { Entity, World } from '../../ecs/world.js';
import { ownedBuildings, ownedSettlers } from '../ai-shared/seat-roster.js';
import type { SystemContext } from '../context.js';
import { homeFamilyCapacity } from '../family/home-quality.js';
import { builtHomeType, familyCountOf } from '../family/households.js';
import { personalFightPoints } from '../progression/index.js';
import { edibleGoodFormOf, foldDishes, hasNoTrade, isFighter } from '../readviews/index.js';
import { assignedWorkers } from '../stores/assigned-workers.js';
import { seatStockOf, workerPostsOf } from '../stores/index.js';

/** A building type's posts, every slot's head count summed. */
function postsOfType(ctx: SystemContext, buildingType: number): number {
  let posts = 0;
  for (const post of workerPostsOf(ctx.content, buildingType)) posts += post.count;
  return posts;
}

/** A building's staffing as the history counts it: workers bound to it over its type's posts, or for a
 *  finished home the families living in it over the families it takes. */
export interface BuildingStaffing {
  readonly staffed: number;
  readonly posts: number;
  readonly home: boolean;
}

/** {@link BuildingStaffing} of `e`, of `buildingType`; `postsByType` memoizes the type's posts over one
 *  pass. */
export function buildingStaffing(
  world: World,
  ctx: SystemContext,
  e: Entity,
  buildingType: number,
  postsByType: Map<number, number>,
): BuildingStaffing {
  const home = builtHomeType(world, ctx, e);
  if (home !== undefined) {
    return { staffed: familyCountOf(world, e), posts: homeFamilyCapacity(world, ctx, e, home), home: true };
  }
  let posts = postsByType.get(buildingType);
  if (posts === undefined) {
    posts = postsOfType(ctx, buildingType);
    postsByType.set(buildingType, posts);
  }
  return { staffed: assignedWorkers(world, e).length, posts, home: false };
}

function addWornSlot(worn: Map<number, number>, slot: { readonly goodType: number } | null): void {
  if (slot !== null) worn.set(slot.goodType, (worn.get(slot.goodType) ?? 0) + GEAR_SLOT_UNITS);
}

/** Add the goods `equipment`'s slots hold to `worn`, one unit a slot. */
function addWorn(worn: Map<number, number>, equipment: Readonly<EquipmentData> | undefined): void {
  if (equipment === undefined) return;
  addWornSlot(worn, equipment.boots);
  addWornSlot(worn, equipment.tool);
  addWornSlot(worn, equipment.weapon);
  addWornSlot(worn, equipment.armor);
  for (const slot of equipment.misc) addWornSlot(worn, slot);
}

function countPeople(
  world: World,
  ctx: SystemContext,
  player: number,
  totals: Record<HistoryTotal, number>,
  worn: Map<number, number>,
): Map<number, SoldierKitCount> {
  const kits = new Map<number, SoldierKitCount>();
  for (const e of ownedSettlers(world, player)) {
    const equipment = world.tryGet(e, Equipment);
    addWorn(worn, equipment);
    if (world.has(e, Residence)) totals.housedPeople++;
    if (world.has(e, Age)) {
      totals.children++;
      continue;
    }
    if (!isFighter(world, ctx.content, e)) {
      totals.adults++;
      if (world.has(e, Female)) totals.adultWomen++;
      else totals.adultMen++;
      if (hasNoTrade(world, e)) totals.idleAdults++;
      continue;
    }
    totals.soldiers++;
    const key = soldierKitKey(equipment?.weapon?.goodType, equipment?.armor?.goodType);
    let kit = kits.get(key);
    if (kit === undefined) {
      kit = { soldiers: 0, experience: 0 };
      kits.set(key, kit);
    }
    kit.soldiers++;
    const progress = world.tryGet(e, SettlerProgress);
    if (progress !== undefined) kit.experience += personalFightPoints(progress.experience);
  }
  return kits;
}

function countBuildings(
  world: World,
  ctx: SystemContext,
  player: number,
  totals: Record<HistoryTotal, number>,
): Map<number, BuildingTypeCount> {
  const types = new Map<number, BuildingTypeCount>();
  const postsByType = new Map<number, number>();
  for (const e of ownedBuildings(world, player)) {
    const building = world.get(e, Building);
    if (building.built < ONE) continue;
    totals.buildings++;
    const { staffed, posts, home } = buildingStaffing(world, ctx, e, building.buildingType, postsByType);
    if (home) {
      totals.housedFamilies += staffed;
      totals.housingFamilies += posts;
    }
    const count = types.get(building.buildingType);
    if (count === undefined) types.set(building.buildingType, { standing: 1, staffed, posts });
    else {
      count.standing++;
      count.staffed += staffed;
      count.posts += posts;
    }
  }
  return types;
}

/**
 * What `player` holds now, with `technologies` discovered. A dish counts as its edible form, the good it
 * is stocked and eaten as, so a food's produced, consumed and held meet on one good. Costs one pass over
 * the seat's people and one over its buildings through the owner rosters, and one stock read per good of
 * the content.
 */
export function playerSample(
  world: World,
  ctx: SystemContext,
  player: number,
  technologies: number,
): PlayerSample {
  const totals = zeroHistoryTotals();
  const worn = new Map<number, number>();
  const soldierKits = countPeople(world, ctx, player, totals, worn);
  const buildingTypes = countBuildings(world, ctx, player, totals);
  const held = seatStockOf(world, player);
  const stock = new Map<number, number>();
  for (const { typeId } of ctx.content.goods) {
    const units = held.units(typeId);
    if (units <= 0) continue;
    const form = edibleGoodFormOf(ctx.content, typeId);
    stock.set(form, (stock.get(form) ?? 0) + units);
  }
  const ledger = playerLedger(world, player);
  const war = playerCombatLedger(world, player);
  const soldiersKilled = enemySoldiersKilledByKit(war);
  const buildingsRazed = enemyBuildingsRazedByType(war);
  totals.technologies = technologies;
  totals.settlersBorn = ledger.settlersBorn;
  totals.humansDied = ledger.humansDied;
  totals.soldiersDied = ledger.soldiersDied;
  totals.humansKilled = ledger.humansKilled;
  totals.buildingsFinished = ledger.buildingsFinished;
  for (const lost of war.buildingsLost.values()) totals.buildingsLost += lost;
  for (const killed of soldiersKilled.values()) totals.enemySoldiersKilled += killed;
  for (const razed of buildingsRazed.values()) totals.enemyBuildingsRazed += razed;
  for (const trained of ledger.settlersTrained.values()) totals.settlersTrained += trained;
  return {
    totals,
    stock,
    worn,
    produced: foldDishes(ctx.content, ledger.goodsProduced),
    consumed: foldDishes(ctx.content, ledger.goodsConsumed),
    soldiersKilled,
    buildingsRazed,
    buildingTypes,
    soldierKits,
  };
}
