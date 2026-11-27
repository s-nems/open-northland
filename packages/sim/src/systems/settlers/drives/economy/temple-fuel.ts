import { Building, JobAssignment, ownerOf, Settler } from '../../../../components/index.js';
import type { Entity, World } from '../../../../ecs/world.js';
import type { SpatialGate } from '../../../../nav/node-circle.js';
import type { NodeId } from '../../../../nav/terrain/index.js';
import type { ContentContext } from '../../../context.js';
import { interactionNodeId } from '../../../footprint/interaction.js';
import { finishedTemples, templeFuelShortfall } from '../../../lifecycle/temple/index.js';
import { isDruidJob, templeFuelGoods, templeFuelSlotOf } from '../../../readviews/index.js';
import { craftsmanLimitAt, jobLimitAt, landReachAt } from '../../../signposts/index.js';
import { manhattan } from '../../../spatial/metric.js';
import { rankLength, rankWalk } from '../../../spatial/walk-rank.js';
import { assignedWorkers } from '../../../stores/assigned-workers.js';
import { isCarrierJob, mergedRecipeOf } from '../../../stores/index.js';
import { walkFetchInput, walkPickupBatch } from '../../atomics/start.js';
import { type PlannerContext, planRank } from '../../planner/context.js';
import { nearestStoreHolding, unclaimedStockOf } from '../../targets/index.js';
import { unreachableGoalVeto } from '../../unreachable-goals.js';

/** One unit per trip, as every craftsman's fetch carries. */
const FUEL_RUN_UNITS = 1;

/** A temple short of fuel and the fuel it burns. */
export interface ShortTemple {
  readonly temple: Entity;
  readonly goodType: number;
}

/**
 * Of the settler's player's finished temples whose fuel `burns` admits and whose store still takes a unit
 * beyond what it holds and the loads on their way, the one holding least, so every temple gets a unit
 * before any fills; on a tie the nearest by the settler's rank length to its door ({@link planRank}), then
 * the lower id. Only a door inside `gate` counts, and a druid skips a temple with a porter of its own,
 * whose work that is (owner ruling). Null when none. A player's temples are few, so they are walked
 * rather than searched.
 */
export function templeShortOf(
  plan: PlannerContext,
  burns: (goodType: number) => boolean,
  gate: SpatialGate,
  avoid: ((cell: NodeId) => boolean) | undefined,
): ShortTemple | null {
  const { world, ctx, terrain, here, owner, supply } = plan;
  if (owner === undefined) return null;
  let best: ShortTemple | null = null;
  let bestShortfall = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  const walk = rankWalk(planRank(plan));
  const druid = isDruidJob(ctx.content, plan.jobType);
  for (const temple of finishedTemples(world, ctx)) {
    if (ownerOf(world, temple) !== owner) continue;
    if (druid && hasPorter(world, ctx, temple)) continue;
    const type = world.tryGet(temple, Building)?.buildingType;
    const goodType = type === undefined ? undefined : templeFuelSlotOf(ctx.content, type)?.goodType;
    if (goodType === undefined || !burns(goodType)) continue;
    const shortfall = templeFuelShortfall(world, ctx, supply, temple);
    if (shortfall <= 0 || shortfall < bestShortfall) continue;
    const door = interactionNodeId(world, ctx, terrain, temple);
    if (door === null || !gate.allowsNode(door) || avoid?.(door) === true) continue;
    // A temple shorter of fuel wins whatever its length, so only a tie caps the walk asked.
    const within = shortfall === bestShortfall ? bestDistance : Number.POSITIVE_INFINITY;
    const distance = rankLength(walk, door, manhattan(terrain, here, door), within);
    if (shortfall === bestShortfall && distance >= bestDistance) continue;
    best = { temple, goodType };
    bestShortfall = shortfall;
    bestDistance = distance;
  }
  return best;
}

function hasPorter(world: World, ctx: ContentContext, temple: Entity): boolean {
  return assignedWorkers(world, temple).some((worker) => {
    const job = world.tryGet(worker, Settler)?.jobType;
    return job !== undefined && job !== null && isCarrierJob(ctx, job);
  });
}

/**
 * Where a settler looks for a temple to feed and its fuel: inside the confinement the door of his post
 * carries for his trade, so the walk toward one temple never brings a farther one into a range that moves
 * with him and draws him past his post's reach. A druid, whom signposts otherwise leave free, feeds them
 * inside a craftsman's reach of his hut (owner ruling). A settler with no post, or with signpost
 * navigation off, keeps `own`.
 */
export function templeFeedGate(plan: PlannerContext, own: SpatialGate): SpatialGate {
  const { world, ctx, terrain, entity, owner, jobType } = plan;
  const post = world.tryGet(entity, JobAssignment)?.workplace;
  if (post === undefined || owner === undefined) return own;
  const door = interactionNodeId(world, ctx, terrain, post);
  if (door === null) return own;
  const hx = terrain.xOf(door);
  const hy = terrain.yOf(door);
  const limit = isDruidJob(ctx.content, jobType)
    ? craftsmanLimitAt(world, ctx.content, terrain, owner, hx, hy)
    : jobLimitAt(world, ctx.content, terrain, jobType, owner, hx, hy);
  return limit ?? own;
}

/**
 * A craftsman whose workplace makes a temple's fuel carries a unit to a temple of his player that runs
 * short of it inside his signpost reach ({@link templeShortOf}), before any other work but a batch he is
 * running: out of his own workplace's stock, else from the nearest store holding one. The delivery rung
 * then takes the unit to a short temple. Owner ruling: the druids feed the temples themselves, porters
 * and traders only help. True when it sent him.
 */
export function planTempleFuelRun(plan: PlannerContext, workplace: Entity): boolean {
  const { world, ctx, terrain, entity, here, owner, supply, targets } = plan;
  if (owner === undefined) return false;
  const fuels = templeFuelGoods(ctx);
  const outputs = mergedRecipeOf(world, ctx, workplace)?.outputs;
  if (outputs === undefined || !outputs.some((line) => fuels.has(line.goodType))) return false;
  if (finishedTemples(world, ctx).length === 0) return false;
  const gate = templeFeedGate(plan, plan.limit ?? landReachAt(terrain, here));
  const avoid = unreachableGoalVeto(world, ctx, entity);
  const makes = (goodType: number): boolean => outputs.some((line) => line.goodType === goodType);
  const short = templeShortOf(plan, makes, gate, avoid);
  if (short === null) return false;
  const { temple, goodType } = short;
  if (unclaimedStockOf(world, ctx, supply, workplace, goodType) > 0) {
    supply.stampSupplyRun(entity, { site: temple, goodType, amount: FUEL_RUN_UNITS });
    walkPickupBatch(plan, workplace, goodType, undefined, FUEL_RUN_UNITS);
    return true;
  }
  const rank = planRank(plan);
  const store = nearestStoreHolding(targets.bands, world, here, rank, goodType, owner, supply, gate, avoid);
  if (store === null) return false;
  supply.stampSupplyRun(entity, { site: temple, goodType, amount: FUEL_RUN_UNITS });
  walkFetchInput(plan, store, goodType, false, FUEL_RUN_UNITS);
  return true;
}
