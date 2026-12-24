import { BUILDING_KIND, type BuildingType, PLACED_CONDITION_FULL_PCT } from '@open-northland/data';
import {
  Building,
  buildTribes,
  DefenceMode,
  Health,
  JobAssignment,
  markBuildingFinished,
  OwnPool,
  ownerOf,
  type Paper,
  PLACING_PAPER_KINDS,
  Position,
  Settler,
  Stockpile,
  stampMissionId,
  stampOwner,
  stockpileEntries,
  takePaper,
  UnderConstruction,
  UnlimitedStock,
  UpgradeLocked,
  Upgrading,
} from '../../components/index.js';
import type { Command } from '../../core/commands/index.js';
import { type LookEntry, lookById, nationStartsLook, upgradedLook } from '../../core/content-index/looks.js';
import { contentIndex, levelOfStage } from '../../core/content-index.js';
import { fx, ONE } from '../../core/fixed.js';
import type { Entity, World } from '../../ecs/world.js';
import { positionOfNode } from '../../nav/halfcell.js';
import { seatPlacementProbe } from '../conflict/contested-ground.js';
import type { SystemContext } from '../context.js';
import { destroyBerryBushesInReserved } from '../economy/berries.js';
import { evictCarcassesFromFootprint } from '../economy/carcasses.js';
import { destroyFieldsUnderBuilding } from '../economy/fields.js';
import { evictLooseGoodsFromFootprint } from '../economy/goods-evict.js';
import { destroyInertDecorInReserved } from '../economy/inert-decor.js';
import { releaseEmployment } from '../economy/jobs/index.js';
import { markShortPool } from '../economy/repair.js';
import { destroySaplingsInReserved } from '../economy/tree-growth.js';
import { clearUpgradeGround } from '../economy/upgrade-ground.js';
import { evictWorkFlagsFromFootprint } from '../economy/work-flag.js';
import { doorNodeOf } from '../footprint/geometry.js';
import { lookPlacementProbe } from '../footprint/placement/building.js';
import { ruledBuildingPool } from '../match/strength-rules.js';
import { evictSettlersFromFootprint } from '../movement/evict.js';
import { houseBuildEnabled } from '../progression/index.js';
import { houseLookOf } from '../readviews/index.js';
import { cancelRoadSitesUnder } from '../roads/sites.js';
import { wakeCrewInside } from '../settlers/planner/idle-replan.js';
import { displaceSignpostsFromFootprint } from '../signposts/index.js';
import { billTablesOf, stockCapacity } from '../stores/index.js';
import { createVehicle } from '../vehicles/create.js';
import { evictVehiclesFromFootprint } from '../vehicles/evict.js';

/**
 * Release every settler bound to `building` before it is destroyed, so no {@link JobAssignment} dangles on
 * a dead entity. The released settler keeps its trade and loses only the post: employment is directed, so a
 * trade taken away here is one nothing gives back.
 *
 * Matches are collected before mutating because `world.remove` deletes from the `JobAssignment` store that
 * `world.query` may be iterating.
 */
export function unbindWorkersOf(world: World, ctx: SystemContext, building: Entity): void {
  const bound: Entity[] = [];
  for (const e of world.query(Settler, JobAssignment)) {
    if (world.get(e, JobAssignment).workplace === building) bound.push(e);
  }
  for (const e of bound) releaseEmployment(world, ctx, e);
}

/** Whether `paper` may be spent on a `buildingType` placement: a placing kind whose named house, if any,
 *  is the one being placed. An open paper's choice never offers a vehicle house. */
function paperCoversPlacement(paper: Paper, buildingType: number, type: BuildingType): boolean {
  if (!PLACING_PAPER_KINDS.has(paper.kind)) return false;
  if (paper.kind === 'placeAny') return type.kind !== BUILDING_KIND.vehicle;
  return paper.param === buildingType;
}

/** Puts the command's building down once its gates pass. A `seatIssued` order is held to the seat's site
 *  reach and to the looks a build menu offers, which map setup, the admin tools and a mission's forced
 *  house skip. */
export function placeBuilding(
  world: World,
  ctx: SystemContext,
  command: Extract<Command, { kind: 'placeBuilding' }>,
  seatIssued: boolean,
): void {
  const look = lookById(contentIndex(ctx.content).looks, command.look);
  if (look === undefined) return;
  const type = contentIndex(ctx.content).commandBuildings.get(look.typeId);
  if (type === undefined) return;
  const paper = command.paper;
  if (
    paper !== undefined &&
    (command.owner === undefined || !paperCoversPlacement(paper, look.typeId, type))
  ) {
    return;
  }
  if (seatIssued && !seatBuildsLook(world, ctx, command.owner, look)) return;

  if (command.force !== true) {
    // A placing paper authorizes the chosen house whether it names one type or lets the player choose any.
    if (
      paper === undefined &&
      command.ignoreTechnology !== true &&
      !houseBuildEnabled(world, ctx, command.owner, look.nation, look.typeId)
    ) {
      return;
    }

    // The seat's placement rule; a mapless sim validates trivially.
    if (
      ctx.terrain !== undefined &&
      !seatPlacementProbe(
        world,
        ctx.content,
        ctx.fog,
        lookPlacementProbe(world, ctx.content, ctx.terrain, look),
        {
          player: command.owner,
          withinReach: seatIssued,
          clearOfArmies: paper === undefined,
        },
      ).canPlace(command.x, command.y)
    ) {
      return;
    }
  } else if (standsOnOpenWater(ctx, type, look, command)) {
    return;
  }

  const underConstruction = paper === undefined && command.underConstruction === true;
  // Original behavior: a finished vehicle house, a map's included, gives way at once to its vehicle with
  // no mission id, as a finished vehicle site does. A vehicle is of a people; a shared set's house names
  // none, so it stands nothing.
  const vehicleType =
    !underConstruction && type.kind === BUILDING_KIND.vehicle ? type.vehicleType : undefined;
  if (vehicleType !== undefined && look.nation === undefined) return;

  // Spent only once every gate has passed, so a refused placement keeps the paper.
  if (paper !== undefined && command.owner !== undefined && !takePaper(world, command.owner, paper)) return;

  if (vehicleType !== undefined && look.nation !== undefined) {
    createVehicle(world, ctx, {
      vehicleType,
      tribe: look.nation,
      ...(command.owner !== undefined ? { owner: command.owner } : {}),
      x: command.x,
      y: command.y,
    });
    return;
  }

  assembleBuilding(world, ctx, type, look, {
    owner: command.owner,
    missionId: command.missionId,
    x: command.x,
    y: command.y,
    underConstruction,
    stockFill: stockFillOf(command),
    initialGoods: command.initialGoods,
    stage: command.stage,
    conditionPct: command.conditionPct,
    hitpoints: command.hitpoints,
    noUpgrade: command.noUpgrade,
    noStockLimit: command.noStockLimit,
  });
}

/** Whether a seat's order may stand `look`: one the build menu offers for a nation the seat builds
 *  ({@link buildTribes}, {@link nationStartsLook}). */
function seatBuildsLook(
  world: World,
  ctx: SystemContext,
  owner: number | undefined,
  look: LookEntry,
): boolean {
  if (owner === undefined) return false;
  const tables = contentIndex(ctx.content).looks;
  for (const nation of buildTribes(world, owner)) {
    if (nationStartsLook(tables, nation, look)) return true;
  }
  return false;
}

/**
 * Whether a forced house would stand with its anchor or door on open water. Original behavior: even a
 * map's or a script's house is refused unless both points lie on a land continent, a ship house
 * (`ignoreContinents`) excepted. The original's other placement tests are not applied to forced houses.
 * Approximation: only open water refuses here, not every ground off a land continent.
 */
function standsOnOpenWater(
  ctx: SystemContext,
  type: BuildingType,
  look: LookEntry,
  command: Extract<Command, { kind: 'placeBuilding' }>,
): boolean {
  const terrain = ctx.terrain;
  if (terrain === undefined || type.ignoreContinents || !terrain.inBounds(command.x, command.y)) return false;
  if (terrain.isWater(terrain.nodeAt(command.x, command.y))) return true;
  const door = doorNodeOf(terrain, look.footprint, command.x, command.y);
  return door !== null && terrain.isWater(door);
}

/**
 * What a finished building's store starts with before its authored goods: nothing, every slot to its
 * capacity (an authored setup), or the slots of the goods it consumes to theirs (the stocked-house paper;
 * original behavior, so a storage house gets nothing from it).
 */
export type StockFill = 'empty' | 'full' | 'inputs';

function stockFillOf(command: Extract<Command, { kind: 'placeBuilding' }>): StockFill {
  if (command.paper !== undefined) return command.paper.kind === 'placeStockedHouse' ? 'inputs' : 'empty';
  return command.fillStock === true ? 'full' : 'empty';
}

/** What {@link assembleBuilding} puts down: the gated `placeBuilding` fields past their gates. */
export interface BuildingSpec {
  readonly owner: number | undefined;
  readonly missionId: number | undefined;
  /** The anchor, a half-cell node. */
  readonly x: number;
  readonly y: number;
  readonly underConstruction: boolean;
  /** Ignored for an `underConstruction` site, whose hold takes delivered materials instead. */
  readonly stockFill: StockFill;
  readonly initialGoods?: readonly { readonly good: number; readonly amount: number }[] | undefined;
  /** The look's stage the house stands at; one the look does not draw stands the type's rung. */
  readonly stage?: number | undefined;
  /** The share of its hit points a finished building starts with, in percent; absent for full. */
  readonly conditionPct?: number | undefined;
  /** The building's own pool in place of its type's, before the building rule sizes it; absent for the
   *  type's, and ignored for a type without hit points. */
  readonly hitpoints?: number | undefined;
  /** It never rises to a higher tier. */
  readonly noUpgrade?: boolean | undefined;
  /** No stock ceiling for the goods its type takes. */
  readonly noStockLimit?: boolean | undefined;
}

/** The hit points a finished building of pool `max` starts with at condition `pct`: at least one, at
 *  most its pool. */
export function conditionHitpoints(max: number, pct: number | undefined): number {
  if (pct === undefined) return max;
  return Math.min(max, Math.max(1, Math.floor((max * pct) / PLACED_CONDITION_FULL_PCT)));
}

/**
 * Put a building of `type` standing as `look`, a look of that type, on the map, every gate already passed:
 * the one assembly the player's placement, a script's house and a workshop's hidden vehicle site share, so
 * all three carry the same components in the same order. Returns the entity.
 */
export function assembleBuilding(
  world: World,
  ctx: SystemContext,
  type: BuildingType,
  look: LookEntry,
  spec: BuildingSpec,
): Entity {
  const index = contentIndex(ctx.content);
  const { underConstruction, stockFill } = spec;
  const e = world.create();
  // The anchor is a half-cell node; its Position is the node's fractional tile coords.
  world.add(e, Position, positionOfNode(spec.x, spec.y));
  const built = underConstruction ? fx.fromInt(0) : ONE;
  // A higher tier placed outright (a map's house, a script's) stands on its rung of the chain, and a wonder
  // on the stage the command names.
  const level = levelOfStage(index, look, spec.stage);
  world.add(e, Building, { buildingType: look.typeId, look: look.id, built, level });
  const amounts = new Map<number, number>();
  const ownPool = look.hitpoints === undefined ? undefined : spec.hitpoints;
  const hitpoints = ruledBuildingPool(world, ownPool ?? look.hitpoints);
  if (ownPool !== undefined) world.add(e, OwnPool, { hitpoints: ownPool });
  if (spec.noUpgrade === true) world.add(e, UpgradeLocked, {});
  if (underConstruction) {
    // The ConstructionSystem ramps Health up as the site rises; it starts at 1 so a foundation is never a
    // 0-HP corpse the CleanupSystem reaps.
    world.add(e, UnderConstruction, { labor: fx.fromInt(0) });
    if (hitpoints !== undefined) world.add(e, Health, { hitpoints: 1, max: hitpoints });
  } else if (stockFill !== 'empty') {
    for (const slot of type.stock) {
      if (stockFill === 'full' || slot.input)
        amounts.set(slot.goodType, stockCapacity(world, ctx, e, slot.goodType));
    }
  }
  // After the fill, so a full start fills to the type's own slots.
  if (spec.noStockLimit === true) world.add(e, UnlimitedStock, {});
  if (!underConstruction) {
    // A house standing from the start needs no record before it produces: it counts as finished at 0.
    if (ctx.tick > 0) markBuildingFinished(world, e, ctx.tick);
    // Authored starting stock is unclamped and not limited to the type's declared slots (Walhalla authors
    // 1000 iron into a 45-capacity barn). Approximation: additive-vs-replace is unobserved in the
    // original, and the verb is "add goods".
    for (const g of spec.initialGoods ?? []) {
      if (g.amount > 0) amounts.set(g.good, (amounts.get(g.good) ?? 0) + g.amount);
    }
    // A placed-built building arrives at full life so it can be besieged, or at the condition a map
    // gives it, on the builders' list with no blow behind it; a type with no extracted `hitpoints`
    // carries no Health and cannot be attacked.
    if (hitpoints !== undefined) {
      world.add(e, Health, { hitpoints: conditionHitpoints(hitpoints, spec.conditionPct), max: hitpoints });
      markShortPool(world, ctx, e);
    }
  }
  world.add(e, Stockpile, { amounts });
  stampOwner(world, e, spec.owner);
  stampMissionId(world, e, spec.missionId);
  // The plot is impassable from this tick. The placement gates ignore work flags, loose goods, carcasses
  // and signposts, so a house may legally land on any of them; each is displaced outward rather than
  // walled in.
  evictSettlersFromFootprint(world, ctx, e);
  evictVehiclesFromFootprint(world, ctx, e);
  evictWorkFlagsFromFootprint(world, ctx, e);
  displaceSignpostsFromFootprint(world, ctx, e);
  evictLooseGoodsFromFootprint(world, ctx, e);
  evictCarcassesFromFootprint(world, ctx, e);
  // Bushes, felled-tree stumps, opened chests and young trees are not a placement obstacle, so the plot
  // may cover them; the original clears landscape decoration in a building's reserved zone.
  destroyBerryBushesInReserved(world, ctx, e);
  destroyInertDecorInReserved(world, ctx, e);
  destroySaplingsInReserved(world, ctx, e);
  // A field declares no build area, so it never refuses a site - this is the only thing that clears one.
  destroyFieldsUnderBuilding(world, ctx, e);
  cancelRoadSitesUnder(world, ctx, e);
  ctx.events.emit({ kind: 'buildingPlaced', entity: e, at: { hx: spec.x, hy: spec.y } });
  return e;
}

/**
 * Begin upgrading a built building into a higher tier - see the command doc. The
 * inventory is stashed on the {@link Upgrading} marker and the emptied {@link Stockpile} becomes the
 * site's build hold, seeded with the bill goods the building already holds.
 *
 * {@link JobAssignment}s and residences deliberately survive: the occupants leave the building but keep
 * their bindings and return when the upgrade completes (source basis: observed original behavior). An
 * in-flight production cycle is left to run out and deposits into the build hold; approximation, the
 * original's mid-upgrade batch behavior is unobserved.
 */
export function upgradeBuilding(
  world: World,
  ctx: SystemContext,
  command: Extract<Command, { kind: 'upgradeBuilding' }>,
): void {
  const building = world.tryGet(command.building, Building);
  if (building === undefined || building.built < ONE) return;
  if (world.has(command.building, UnderConstruction) || world.has(command.building, UpgradeLocked)) return;
  const index = contentIndex(ctx.content);
  const target = command.target ?? index.buildings.get(building.buildingType)?.upgradeTarget;
  // Undefined for a top level, a target off the chain or below it, or malformed content.
  const bill =
    target === undefined
      ? undefined
      : billTablesOf(world, ctx.content).upgradeBillByTarget.get(building.buildingType)?.get(target);
  if (target === undefined || bill === undefined) return;
  const owner = ownerOf(world, command.building);
  const look = houseLookOf(ctx.content, building);
  // Content validation gives every tier a look in the house's set; a tier without one is never started.
  if (look === undefined || upgradedLook(index.looks, look, target) === undefined) return;
  for (let tier = index.buildings.get(building.buildingType)?.upgradeTarget; tier !== undefined; ) {
    if (!houseBuildEnabled(world, ctx, owner, look.nation, tier)) return;
    tier = tier === target ? undefined : index.buildings.get(tier)?.upgradeTarget;
  }

  const stock = world.tryMut(command.building, Stockpile);
  if (stock === undefined) return; // no build hold, so the site could never advance
  const hold = new Map<number, number>();
  const seeded = new Map<number, number>();
  for (const line of bill) {
    const take = Math.min(stock.amounts.get(line.goodType) ?? 0, line.amount);
    if (take <= 0) continue;
    // Accumulate rather than overwrite so a schema-legal duplicated bill line degrades like
    // consumeGoods does instead of destroying the earlier take.
    hold.set(line.goodType, (hold.get(line.goodType) ?? 0) + take);
    seeded.set(line.goodType, (seeded.get(line.goodType) ?? 0) + take);
    const rest = (stock.amounts.get(line.goodType) ?? 0) - take;
    if (rest > 0) stock.amounts.set(line.goodType, rest);
    else stock.amounts.delete(line.goodType);
  }
  world.add(command.building, Upgrading, { target, savedStock: stock.amounts, seeded });
  world.mut(command.building, Stockpile).amounts = hold;
  world.mut(command.building, Building).built = fx.fromInt(0);
  world.add(command.building, UnderConstruction, { labor: fx.fromInt(0) });
  wakeCrewInside(world, command.building); // the occupants leave now, not on the building's idle beat
  // The panel hides the defence window for a site, so an alarm left standing could be neither seen nor
  // lowered and would silently call the garrison back once the upgrade finished.
  world.remove(command.building, DefenceMode);
  clearUpgradeGround(world, ctx, command.building, target);
  evictSettlersFromFootprint(world, ctx, command.building);
  evictVehiclesFromFootprint(world, ctx, command.building);
}

/**
 * Abort an in-flight upgrade - see the command doc. The building's own bill goods that seeded the hold
 * return to the {@link Stockpile} with the stash, and whatever else the hold had accumulated is lost.
 * Type, level, Health, and every binding never changed, so nothing else needs restoring.
 */
export function cancelUpgrade(world: World, command: Extract<Command, { kind: 'cancelUpgrade' }>): void {
  const upgrading = world.tryGet(command.building, Upgrading);
  if (upgrading === undefined || !world.has(command.building, Building)) return;
  const stock = world.tryGet(command.building, Stockpile);
  if (stock !== undefined) {
    // The min defends the invariant that nothing withdraws from a site mid-upgrade.
    const saved = world.mut(command.building, Upgrading).savedStock;
    for (const [goodType, amount] of stockpileEntries({ amounts: upgrading.seeded })) {
      const back = Math.min(stock.amounts.get(goodType) ?? 0, amount);
      if (back > 0) saved.set(goodType, (saved.get(goodType) ?? 0) + back);
    }
    // The stash Map is exclusively the marker's; with the marker removed below, handing it back whole is safe.
    world.mut(command.building, Stockpile).amounts = saved;
  }
  world.mut(command.building, Building).built = ONE;
  world.remove(command.building, UnderConstruction);
  world.remove(command.building, Upgrading);
}
