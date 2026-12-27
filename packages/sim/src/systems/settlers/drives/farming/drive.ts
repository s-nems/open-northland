// The field lifecycle itself (growth, the sow/water/reap effects) lives in ../../../economy/fields.ts; this
// module decides what a farmer does next. The actions and their animations are the original's own farmer
// atomics.

import {
  Building,
  CARRY_CAPACITY,
  Crop,
  FarmTask,
  HarvestFocus,
  JobAssignment,
  ownerOf,
  Position,
  UnderConstruction,
} from '../../../../components/index.js';
import type { Entity, World } from '../../../../ecs/world.js';
import { nodeOfPosition } from '../../../../nav/halfcell.js';
import type { NodeId } from '../../../../nav/terrain/index.js';
import type { SystemContext } from '../../../context.js';
import { type FarmingSpec, farmWorkGood } from '../../../economy/fields.js';
import { liveHaulFlag } from '../../../economy/work-flag.js';
import { dynamicBlockOverlay, routeRegions } from '../../../footprint/index.js';
import { workplaceStaffable } from '../../../progression/index.js';
import { atomicDuration } from '../../../readviews/animations.js';
import { closer, manhattan } from '../../../spatial/metric.js';
import { resourcesNearNode } from '../../../spatial/resources.js';
import { rankLength, rankWalk } from '../../../spatial/walk-rank.js';
import { buildingWorkerJobs } from '../../../stores/index.js';
import { atOrWalk, startAtomic, startPickup } from '../../atomics/start.js';
import { enterBuilding } from '../../enter-building.js';
import { type PlannerContext, planRank } from '../../planner/context.js';
import { type IdleStands, standsStillForMachine } from '../../planner/idle-replan.js';
import { interactionCell, jobAtomics, unreachableWorkCell, type WorkCellGates } from '../../targets/index.js';
import { unreachableGoals } from '../../unreachable-goals.js';
import type { FarmClaims } from './claims.js';
import { nearestFarmSheaf, nextSowNode } from './targets.js';

/**
 * The farm a bound settler should work as a field-farmer, with the farmed good's resolved spec, or null when
 * the settler is not the field trade here. The plant atomic is the gate: a farm's carrier slot shares the
 * building but may not sow, so it falls through to the porter rung.
 */
function boundFarmTarget(
  world: World,
  ctx: SystemContext,
  settler: Entity,
  jobType: number,
  tribe: number,
): { farm: Entity; spec: FarmingSpec } | null {
  const binding = world.tryGet(settler, JobAssignment);
  if (binding === undefined) return null;
  const b = binding.workplace;
  const building = world.tryGet(b, Building);
  if (building === undefined) return null;
  // `jobtypes.ini` farmer `mustHaveFinishedWorkHouseFlag 1`: a farm still being raised fields no crew.
  if (world.has(b, UnderConstruction)) return null;
  const spec = farmWorkGood(world, ctx, b);
  if (spec === null) return null;
  if (!jobAtomics(ctx, jobType).has(spec.plantAtomic)) return null; // not the field trade (a carrier)
  if (!buildingWorkerJobs(world, ctx, b).has(jobType)) return null;
  if (!workplaceStaffable(world, ctx, ownerOf(world, b), tribe, building.buildingType)) return null;
  if (!world.has(b, Position)) return null;
  return { farm: b, spec };
}

const NO_FIELDS: readonly Entity[] = [];

/**
 * The field-cultivation loop for a settler bound to a farm or herb hut: carry a cut pile home, sow while
 * the plot is under its cap, reap a ripe field, water the least-grown field, else wait inside. Returns
 * false only for a settler that is not a field trade here.
 *
 * The rung order is the original's (the same for the farmer and the herb guy): a cut pile the house has
 * demand for, else a free plantable spot while fewer than the cap stand, else a ripe field, else the lowest
 * field. Approximations: the original picks the ripe field by worker id and the thirsty one at random among
 * the lowest, where this takes the nearest; and it keeps reaping into a full store until a flush trip, where
 * reap and carry pause while no store can take the crop. With `idle`, a machine seat's farmer waiting
 * inside waits for its idle beat.
 */
export function planFarmer(plan: PlannerContext, claims: FarmClaims, idle?: IdleStands): boolean {
  const { world, ctx, terrain, entity: e, here, targets } = plan;
  const settler = plan.identity;
  const bound = boundFarmTarget(world, ctx, e, plan.jobType, plan.tribe);
  if (bound === null) return false;
  // A reap stroke ends the task; this rung picks the field again itself, and the strokes bank on the crop.
  if (world.has(e, HarvestFocus)) world.remove(e, HarvestFocus);
  const { farm, spec } = bound;
  // Original behavior: a farmer sows, waters, reaps and gathers around his work centre, which starts at
  // the farm and the player may move. The herb gatherer's movable centre is our extension of it.
  const flag = liveHaulFlag(world, e);
  const fp = world.get(flag?.flag ?? farm, Position);
  const fn = nodeOfPosition(fp.x, fp.y);
  const anchor = terrain.nodeAtClamped(fn.hx, fn.hy);

  /** One field action lasts its clip once: each farmer clip fires its cue (`PLANT` 15, `GROW` 16,
   *  `TRANSFORM` 18 of `logicdefines.inc`) on one frame per play. */
  const clipTicks = (atomic: number): number => atomicDuration(ctx.content, settler, atomic);

  /** Claim `node` for this settler's next action, so colleagues planned later this tick skip it. */
  const take = (node: NodeId, sow: boolean, target?: Entity): void => {
    claims.nodes.add(node);
    if (target !== undefined) claims.targets.add(target);
    if (sow) claims.byFarm.set(farm, (claims.byFarm.get(farm) ?? 0) + 1);
    world.add(e, FarmTask, { farm, node, sow, ...(target !== undefined ? { target } : {}) });
  };

  // The reachability layers every field and sheaf pick is filtered through. A field is worked from its own
  // node, so a walled-in one is a goal `findPath` always rejects and the nearest-first pick would re-choose
  // that same doomed field every replan.
  const gates: WorkCellGates = {
    terrain,
    blocked: dynamicBlockOverlay(world, ctx, terrain),
    memo: unreachableGoals(world, ctx, e),
    regions: routeRegions(world, ctx, terrain),
    limit: plan.limit,
  };

  // One pass over this farm's fields serves the plot cap and both picks over the canonical list: the
  // nearest unclaimed ripe field by (distance, cell), and the least-grown thirsty field, nearest among
  // equals. Approximation: the can serving the laggards is what keeps a ring-watered plot ripening a few
  // fields at a time instead of as one cohort.
  let fields = 0;
  let ripe: Entity | null = null;
  let ripeCell = 0 as NodeId;
  let ripeDist = Number.POSITIVE_INFINITY;
  let thirsty: Entity | null = null;
  let thirstyStage = Number.POSITIVE_INFINITY;
  let thirstyCell = 0 as NodeId;
  let thirstyDist = Number.POSITIVE_INFINITY;
  const walk = rankWalk(planRank(plan));
  // The farm's own fields, then the map's unowned ones around the centre, walked as one run without joining
  // them. Only fields inside the centre's radius count, so a plot left behind by a moved flag neither holds
  // the cap nor draws the farmer back; it is worked again once the centre returns.
  const own = targets.cropsByFarm.get(farm) ?? NO_FIELDS;
  const anchorCoords = terrain.coordsOf(anchor);
  const near = resourcesNearNode(world, anchorCoords.x, anchorCoords.y, spec.farming.fieldRadius);
  for (let i = 0, count = own.length + near.length; i < count; i++) {
    const owned = i < own.length;
    const c = (owned ? own[i] : near[i - own.length]) as Entity;
    // A placement earlier in the pass may have cleared an owned field the farm's list still holds.
    const crop = world.tryGet(c, Crop);
    if (crop === undefined || (!owned && crop.farm !== null)) continue;
    if (crop.goodType !== spec.goodType) continue;
    const cp = world.get(c, Position);
    const cn = nodeOfPosition(cp.x, cp.y);
    if (manhattan(terrain, anchor, terrain.nodeAtClamped(cn.hx, cn.hy)) > spec.farming.fieldRadius) continue;
    // The farm's own field counts before the reachability gate: the plot cap is a fact about the plot, not
    // about whether this farmer can reach a field of it, and the reclaim sweep frees the slot of a sealed
    // one. Nothing frees an unowned field's, so that one counts only within reach.
    let cell: NodeId | undefined;
    if (!owned) {
      cell = interactionCell(world, ctx, terrain, c, here);
      if (unreachableWorkCell(gates, here, cell)) continue;
    }
    fields++;
    if (claims.targets.has(c)) continue;
    // A growing field further along than the thirstiest so far cannot be picked, so its cell is not resolved.
    if (crop.stage < crop.stages && crop.stage > thirstyStage) continue;
    cell ??= interactionCell(world, ctx, terrain, c, here);
    if (claims.nodes.has(cell)) continue;
    if (owned && unreachableWorkCell(gates, here, cell)) continue;
    // A ripe field ranks against the ripe ones, a growing one only against those at its own stage.
    const ripens = crop.stage >= crop.stages;
    const within = ripens ? ripeDist : crop.stage === thirstyStage ? thirstyDist : Number.POSITIVE_INFINITY;
    const dist = rankLength(walk, cell, manhattan(terrain, here, cell), within);
    if (ripens) {
      if (closer(dist, cell, ripeDist, ripeCell)) {
        ripe = c;
        ripeDist = dist;
        ripeCell = cell;
      }
    } else if (
      crop.stage < thirstyStage ||
      (crop.stage === thirstyStage && closer(dist, cell, thirstyDist, thirstyCell))
    ) {
      thirsty = c;
      thirstyStage = crop.stage;
      thirstyDist = dist;
      thirstyCell = cell;
    }
  }

  // Any store that could take the crop: the farm's own slot, or a warehouse the delivery rung overflows to.
  const cropSinkExists = (): boolean => targets.sinks.has(spec.goodType);

  // Carry a cut sheaf home; the delivery rung routes the load into the farm's own store, or overflows it to
  // the nearest warehouse with room.
  const sheaf = nearestFarmSheaf(plan, { anchor, spec, claims, gates });
  if (sheaf !== null && cropSinkExists()) {
    const cell = interactionCell(world, ctx, terrain, sheaf, here);
    take(cell, false, sheaf);
    atOrWalk(world, e, here, cell, () =>
      startPickup(world, ctx, e, settler, sheaf, spec.goodType, CARRY_CAPACITY),
    );
    return true;
  }

  // Sow the next field while the plot around the centre is under its cap, in-flight sow-walks counted in.
  // The cap belongs to the plot, not its crew - extra farmers turn it over faster without enlarging it; a
  // farmer flagged elsewhere starts a plot of his own.
  if (fields + (claims.byFarm.get(farm) ?? 0) < spec.farming.maxFields) {
    const node = nextSowNode(plan, { anchor, spec, claims, gates });
    if (node !== null) {
      take(node, true);
      const at = terrain.coordsOf(node);
      atOrWalk(world, e, here, node, () =>
        startAtomic(
          world,
          e,
          spec.plantAtomic,
          { kind: 'sow', farm, goodType: spec.goodType, x: at.x, y: at.y },
          clipTicks(spec.plantAtomic),
          farm,
        ),
      );
      return true;
    }
  }

  // Reap the nearest ripe field; the yield drops as a sheaf where it stood.
  if (ripe !== null && cropSinkExists()) {
    const node = ripe;
    take(ripeCell, false, node);
    atOrWalk(world, e, here, ripeCell, () =>
      startAtomic(
        world,
        e,
        spec.harvestAtomic,
        { kind: 'harvest', resource: node, goodType: spec.goodType },
        clipTicks(spec.harvestAtomic),
        node,
      ),
    );
    return true;
  }

  // Water the least-grown field; every growth stage costs a watering, which reaches the ring around it.
  if (thirsty !== null) {
    const crop = thirsty;
    take(thirstyCell, false, crop);
    atOrWalk(world, e, here, thirstyCell, () =>
      startAtomic(
        world,
        e,
        spec.cultivateAtomic,
        { kind: 'water', crop },
        clipTicks(spec.cultivateAtomic),
        crop,
      ),
    );
    return true;
  }

  // Nothing to tend this tick: wait inside the farm.
  enterBuilding(world, e, farm, here, interactionCell(world, ctx, terrain, farm, here), () => {
    if (idle !== undefined && standsStillForMachine(world, e)) idle.stand(e, false, true);
  });
  return true;
}
