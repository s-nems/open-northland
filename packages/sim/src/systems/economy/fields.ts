import { type ContentSet, type FootprintCell, footprintCellDx, type GoodFarming } from '@open-northland/data';
import {
  Building,
  Crop,
  LandscapeResource,
  Position,
  Resource,
  StrandedField,
} from '../../components/index.js';
import { contentIndex, jobAllowsAtomic } from '../../core/content-index.js';
import type { Entity, World } from '../../ecs/world.js';
import {
  hexNeighboursOf,
  nodeHxOfPosition,
  nodeHyOfPosition,
  nodeOfPosition,
  positionOfNode,
} from '../../nav/halfcell.js';
import type { ContentContext, System, SystemContext } from '../context.js';
import { buildingFieldZone, fieldZoneReach, translatedCells } from '../footprint/geometry.js';
import {
  dynamicBlockOverlay,
  stampResourceFootprint,
  stampResourceFootprintOrFallback,
  unstampResourceFootprint,
  workFlagBlockerCounts,
} from '../footprint/index.js';
import { dueForGrowth } from '../landscape/growth-clock.js';
import { someBuildingNear } from '../spatial/buildings.js';
import { cropsNearNode } from '../spatial/crops.js';
import { resourcesAtNode } from '../spatial/resources.js';
import { stockpilesAtNode } from '../spatial/stockpiles.js';

// Source basis for the sow, water and reap loop: its vocabulary is readable original data (`goodtypes.ini`
// wheat atomics 34/35/29 and herb atomics 34/35/31 plus `isProducedOnMapFlag`, `landscapetypes.ini` wheat
// lanes 27/28/29 and herb lanes 33/34/35 with `maximumValency 5`); its plot size and radius are the content
// `farming` block's calibration. Any good carrying the three atomics and a `farming` block runs it.

// A field grows one valency step per `GROW` transition (`wheat (growing)` `transition 7 27 2 +1 0`:
// `LANDSCAPE_TRANSITION_GROW`, modifier `DELTA`, +1) up to `maximumValency 5`. The cultivate clip fires it
// (`atomicanimations.ini` `event 14 16`, `ATOMIC_ANIMATION_EVENT_TYPE_GROW` in `logicdefines.inc`). Original
// behavior: the landscape growth trigger that grows the bushes and trees fires it on every field too.

/** A field-farmed good's resolved loop parameters: its content `farming` block plus the
 *  `atomicForPlanting` / `atomicForCultivating` / `atomicForHarvesting` ids. */
export interface FarmingSpec {
  readonly goodType: number;
  readonly farming: GoodFarming;
  readonly plantAtomic: number;
  readonly cultivateAtomic: number;
  readonly harvestAtomic: number;
}

/**
 * Resolve a good's {@link FarmingSpec}, or null when it is not field-farmed: no `farming` block, or any of
 * the three loop atomics missing.
 */
function farmingSpecFor(content: ContentSet, goodType: number): FarmingSpec | null {
  const good = contentIndex(content).goods.get(goodType);
  if (good?.farming === undefined) return null;
  const { plant, cultivate, harvest } = good.atomics;
  if (plant === undefined || cultivate === undefined || harvest === undefined) return null;
  return {
    goodType,
    farming: good.farming,
    plantAtomic: plant,
    cultivateAtomic: cultivate,
    harvestAtomic: harvest,
  };
}

/**
 * The field-farmed good a workplace cultivates, or null when it farms none: the first of the building type's
 * `produces` goods that resolves a {@link FarmingSpec}, a fixed content array so the pick is deterministic.
 * The data-driven farm test, never a hardcoded building-type id.
 */
export function farmWorkGood(world: World, ctx: ContentContext, workplace: Entity): FarmingSpec | null {
  const b = world.tryGet(workplace, Building);
  return b === undefined ? null : farmedGoodOf(ctx.content, b.buildingType);
}

/** {@link farmWorkGood} by building type. */
export function farmedGoodOf(content: ContentSet, buildingType: number): FarmingSpec | null {
  const type = contentIndex(content).buildings.get(buildingType);
  if (type === undefined) return null;
  for (const goodType of type.produces) {
    const spec = farmingSpecFor(content, goodType);
    if (spec !== null) return spec;
  }
  return null;
}

/** Whether a `jobType` worker posted at `buildingType` sows its fields: the farm's trade that may plant the
 *  farmed good, not the carrier sharing the building. */
export function sowsFieldsAt(content: ContentSet, jobType: number, buildingType: number): boolean {
  const spec = farmedGoodOf(content, buildingType);
  return spec !== null && jobAllowsAtomic(content, jobType, spec.plantAtomic);
}

/** Whether a resource, field or stockpile already occupies half-cell node `(hx, hy)` for sowing purposes.
 *  Both halves of the sow race share this rule, so it must read live state: a field or heap that landed on
 *  the node since the planner chose it still has to reject the swing. A membership test, so the node
 *  indexes' superset answers need no canonical ordering. */
export function sowNodeOccupied(world: World, hx: number, hy: number): boolean {
  return stockpilesAtNode(world, hx, hy).length > 0 || resourcesAtNode(world, hx, hy).length > 0;
}

/** Walkable ground under a building's art is still unavailable for crops. */
function insideBuildingFieldZone(world: World, content: ContentSet, hx: number, hy: number): boolean {
  return someBuildingNear(world, hx, hy, fieldZoneReach(content), (entity) => {
    const zone = buildingFieldZone(content, world.get(entity, Building));
    const position = world.get(entity, Position);
    const anchorHx = nodeHxOfPosition(position.x, position.y);
    const anchorHy = nodeHyOfPosition(position.x, position.y);
    const reach = zoneReachOf(zone);
    const dx = hx - anchorHx;
    const dy = hy - anchorHy;
    if (dx < reach.minDx || dx > reach.maxDx || dy < reach.minDy || dy > reach.maxDy) return false;
    for (const cell of zone) {
      if (footprintCellDx(anchorHy, cell) === dx && cell.dy === dy) return true;
    }
    return false;
  });
}

/** The anchor-relative box a zone's cells can land in under either anchor-row parity. */
interface ZoneReach {
  readonly minDx: number;
  readonly maxDx: number;
  readonly minDy: number;
  readonly maxDy: number;
}

const zoneReaches = new WeakMap<readonly FootprintCell[], ZoneReach>();

function zoneReachOf(zone: readonly FootprintCell[]): ZoneReach {
  let reach = zoneReaches.get(zone);
  if (reach !== undefined) return reach;
  let minDx = Number.POSITIVE_INFINITY;
  let maxDx = Number.NEGATIVE_INFINITY;
  let minDy = Number.POSITIVE_INFINITY;
  let maxDy = Number.NEGATIVE_INFINITY;
  for (const cell of zone) {
    for (const anchorHy of ANCHOR_ROW_PARITIES) {
      const dx = footprintCellDx(anchorHy, cell);
      minDx = Math.min(minDx, dx);
      maxDx = Math.max(maxDx, dx);
    }
    minDy = Math.min(minDy, cell.dy);
    maxDy = Math.max(maxDy, cell.dy);
  }
  reach = { minDx, maxDx, minDy, maxDy };
  zoneReaches.set(zone, reach);
  return reach;
}

/** An even and an odd anchor row, the two parities {@link footprintCellDx} tells apart. */
const ANCHOR_ROW_PARITIES = [0, 1] as const;

/**
 * Apply a completed `sow` swing: plant a {@link Crop} field of `goodType` for `farm` at half-cell node
 * `(x, y)`. A node taken since the planner chose it plants nothing, the same raced-target no-op stance
 * every goods effect takes.
 */
export function applySow(
  world: World,
  ctx: SystemContext,
  effect: { farm: Entity; goodType: number; x: number; y: number },
): void {
  const spec = farmingSpecFor(ctx.content, effect.goodType);
  if (spec === null) return; // content changed under the swing
  // A field grows only on plantable ground (the original's `biocanplanton` class - grass, never sand; the
  // plant swing itself re-tests `CanPlantBioAtTargetMapPosition` and drops the target when it fails); the
  // planner already filters, this is the completion-time re-check every goods effect carries.
  if (ctx.terrain !== undefined && !ctx.terrain.isPlantable(ctx.terrain.nodeAtClamped(effect.x, effect.y)))
    return;
  // A road laid since the planner chose the node: the original refuses a plant on a road point.
  if (ctx.terrain?.isRoad(ctx.terrain.nodeAtClamped(effect.x, effect.y)) === true) return;
  if (sowNodeOccupied(world, effect.x, effect.y)) return;
  if (insideBuildingFieldZone(world, ctx.content, effect.x, effect.y)) return;
  // Blocked since the planner chose it: a field there would be unreachable from birth. Tests the same
  // memoized overlay `nextSowNode` filtered on, since a narrower one would admit a node it had rejected.
  // A work flag planted there since holds the node as well.
  if (ctx.terrain !== undefined) {
    const node = ctx.terrain.nodeAtClamped(effect.x, effect.y);
    if (dynamicBlockOverlay(world, ctx, ctx.terrain).has(node)) return;
    if (workFlagBlockerCounts(world, ctx.content, ctx.terrain).markers(node) > 0) return;
  }
  const e = world.create();
  world.add(e, Position, positionOfNode(effect.x, effect.y));
  world.add(e, Resource, { goodType: effect.goodType, remaining: 0, harvestAtomic: spec.harvestAtomic });
  // Landscape-derived on real content, anchor-only on fixture content whose farmed good ships no record.
  stampResourceFootprintOrFallback(world, ctx.content, e, effect.goodType);
  world.add(e, Crop, {
    goodType: effect.goodType,
    // A farm razed under the swing leaves a field of nobody's, as releaseFieldsOf leaves the standing ones.
    farm: world.isAlive(effect.farm) ? effect.farm : null,
    stage: 1,
    stages: spec.farming.stages,
    yieldUnits: spec.farming.yieldPerField,
  });
}

/** Release the fields of `farm` before it is destroyed: they stand on like the map's own, for any farm in
 *  reach to work. */
export function releaseFieldsOf(world: World, farm: Entity): void {
  for (const e of world.query(Crop)) {
    if (world.get(e, Crop).farm !== farm) continue;
    world.mut(e, Crop).farm = null;
    world.remove(e, StrandedField);
  }
}

/** Turn a placed growing-field landscape into a workable crop outside standing building zones. Its
 * authored valency is its growth stage; the live draw follows later growth from that stage. */
export function createMapCrop(
  world: World,
  content: ContentSet,
  placement: { goodType: number; x: number; y: number; stage: number; gfxIndex: number; landscapeId: number },
): Entity | null {
  const spec = farmingSpecFor(content, placement.goodType);
  if (spec === null || placement.stage < 1 || placement.stage > spec.farming.stages) return null;
  if (sowNodeOccupied(world, placement.x, placement.y)) return null;
  if (insideBuildingFieldZone(world, content, placement.x, placement.y)) return null;
  const e = world.create();
  world.add(e, Position, positionOfNode(placement.x, placement.y));
  world.add(e, Resource, {
    goodType: placement.goodType,
    remaining: placement.stage === spec.farming.stages ? spec.farming.yieldPerField : 0,
    harvestAtomic: spec.harvestAtomic,
    gfxIndex: placement.gfxIndex,
  });
  if (!stampResourceFootprint(world, content, e, placement.goodType, placement.gfxIndex)) {
    world.destroy(e);
    return null;
  }
  world.add(e, LandscapeResource, { id: placement.landscapeId });
  world.add(e, Crop, {
    goodType: placement.goodType,
    farm: null,
    stage: placement.stage,
    stages: spec.farming.stages,
    yieldUnits: spec.farming.yieldPerField,
  });
  return e;
}

/**
 * Apply a completed `water` (cultivate) swing at `crop`: one growth step for that field and for every field
 * on its six lattice neighbours. Approximation: the cue's reach is not readable; the ring is the lattice's
 * six nearest nodes under its odd-row stagger. A target reaped or razed since the planner chose it waters
 * nothing.
 */
export function applyWater(world: World, crop: Entity): void {
  const p = world.tryGet(crop, Position);
  if (p === undefined || !world.has(crop, Crop)) return;
  const { hx, hy } = nodeOfPosition(p.x, p.y);
  growFieldsAt(world, hx, hy);
  for (const n of hexNeighboursOf(hx, hy)) growFieldsAt(world, n.hx, n.hy);
}

/** Step every field standing on node `(hx, hy)` one stage. */
function growFieldsAt(world: World, hx: number, hy: number): void {
  for (const e of resourcesAtNode(world, hx, hy)) growField(world, e);
}

/** Step `e` one stage when it is an unripe field; the top stage frees its yield, a ripe one stands. */
function growField(world: World, e: Entity): void {
  const crop = world.tryGet(e, Crop);
  if (crop === undefined || crop.stage >= crop.stages) return;
  const grown = world.mut(e, Crop);
  grown.stage += 1;
  if (grown.stage >= grown.stages) world.mut(e, Resource).remaining = grown.yieldUnits;
}

/** Grow every field in this run's map section one stage on the landscape growth trigger, watered or not. */
export const fieldGrowthSystem: System = (world, ctx) => {
  for (const e of dueForGrowth(world, ctx, cropsNearNode)) growField(world, e);
};

/**
 * Destroy every field standing under `building`'s walls. A field is worked from the node it stands on, so a
 * wall over that node puts it permanently out of reach and it would hold one of the farm's `maxFields`
 * slots forever. Clear the reserved zone too: its walkable margin can lie under the building's art.
 * Bounded by the footprint: one node probe per reserved cell.
 */
export function destroyFieldsUnderBuilding(world: World, ctx: SystemContext, building: Entity): void {
  const terrain = ctx.terrain;
  if (terrain === undefined) return;
  const b = world.tryGet(building, Building);
  const p = world.tryGet(building, Position);
  if (b === undefined || p === undefined) return;
  const zone = buildingFieldZone(ctx.content, b);
  const { hx, hy } = nodeOfPosition(p.x, p.y);
  for (const cell of translatedCells(terrain, zone, hx, hy)) {
    const at = terrain.coordsOf(cell);
    // Copied first: the probe hands back the index's live node bucket, which the destroys below splice.
    for (const e of [...resourcesAtNode(world, at.x, at.y)]) {
      if (!world.has(e, Crop)) continue;
      unstampResourceFootprint(world, e);
      world.destroy(e);
    }
  }
}
