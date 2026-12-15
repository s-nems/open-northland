import {
  Building,
  JobAssignment,
  ownerOf,
  Position,
  Resource,
  UnderConstruction,
} from '../../../components/index.js';
import { contentIndex } from '../../../core/content-index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { nodeHxOfPosition, nodeHyOfPosition } from '../../../nav/halfcell.js';
import type { SpatialGate } from '../../../nav/node-circle.js';
import type { NodeId, TerrainGraph } from '../../../nav/terrain/index.js';
import type { MapContext, SystemContext } from '../../context.js';
import { positionedInteractionCell, positionedStanceCells, resourceWorkCell } from '../../footprint/index.js';
import { interactionCellOf } from '../../footprint/interaction.js';
import { workplaceStaffable } from '../../progression/index.js';
import { buildingWorkerJobs, mergedRecipeOf, refillsOwnStock } from '../../stores/index.js';

const EMPTY_ATOMICS: ReadonlySet<number> = new Set<number>();

/**
 * The atomic ids a job may run, from `jobtypes`. An unknown jobType yields an empty set, so a settler
 * whose job is absent from content harvests nothing rather than everything.
 */
export function jobAtomics(ctx: SystemContext, jobType: number): ReadonlySet<number> {
  return contentIndex(ctx.content).atomicsByJob.get(jobType) ?? EMPTY_ATOMICS;
}

/** Resolve a settler's still-usable bound producing workplace. */
export function boundWorkplaceTarget(
  world: World,
  ctx: SystemContext,
  settler: Entity,
  jobType: number,
  tribe: number,
): Entity | null {
  const binding = world.tryGet(settler, JobAssignment);
  if (binding === undefined) return null;
  const workplace = binding.workplace;
  const building = world.tryGet(workplace, Building);
  if (building === undefined) return null;
  // A trade needs its workhouse finished (`jobtypes.ini` `mustHaveFinishedWorkHouseFlag`, per-job data,
  // applied as a blanket because the flag is not extracted). An upgrading workplace stashes its stock,
  // which reads as empty input slots, so an ungated producer would shuttle inputs store to store.
  if (world.has(workplace, UnderConstruction)) return null;
  if (mergedRecipeOf(world, ctx, workplace) === undefined && !refillsOwnStock(world, ctx, workplace))
    return null;
  if (!buildingWorkerJobs(world, ctx, workplace).has(jobType)) return null;
  if (!workplaceStaffable(world, ctx, ownerOf(world, workplace), tribe, building.buildingType)) return null;
  if (!world.has(workplace, Position)) return null;
  return workplace;
}

/** Resolve a target entity to the node the settler can actually interact from. */
export function interactionCell(
  world: World,
  ctx: MapContext,
  terrain: TerrainGraph,
  entity: Entity,
  from?: NodeId,
): NodeId {
  const door = interactionCellOf(world, ctx, terrain, entity);
  if (door !== null) return door;
  if (world.has(entity, Resource)) return resourceWorkCell(world, ctx, terrain, entity, from);
  return positionedInteractionCell(world, ctx, terrain, entity, from);
}

/**
 * {@link interactionCell} when `gate` allows it, else null. A plain positioned target resolves to its
 * anchor or a cell of its stance pool, so one whose pool lies where {@link SpatialGate.mayAllowNear} rules
 * everything out is refused before the pick among the pool's cells.
 */
export function allowedInteractionCell(
  world: World,
  ctx: MapContext,
  terrain: TerrainGraph,
  entity: Entity,
  gate: SpatialGate,
  from?: NodeId,
): NodeId | null {
  if (
    gate.mayAllowNear !== undefined &&
    interactionCellOf(world, ctx, terrain, entity) === null &&
    !world.has(entity, Resource) &&
    !mayAllowStance(world, ctx, terrain, entity, gate)
  ) {
    return null;
  }
  const cell = interactionCell(world, ctx, terrain, entity, from);
  return gate.allowsNode(cell) ? cell : null;
}

/** Whether `gate` may allow a cell of positioned `entity`'s stance pool or its anchor, the cells
 *  {@link positionedInteractionCell} picks among. */
function mayAllowStance(
  world: World,
  ctx: MapContext,
  terrain: TerrainGraph,
  entity: Entity,
  gate: SpatialGate,
): boolean {
  const p = world.get(entity, Position);
  const anchor = terrain.nodeAtClamped(nodeHxOfPosition(p.x, p.y), nodeHyOfPosition(p.x, p.y));
  const ax = terrain.xOf(anchor);
  const ay = terrain.yOf(anchor);
  const pool = positionedStanceCells(world, ctx, terrain, entity);
  let reach = 0;
  for (let i = 0; i < pool.length; i++) {
    const cell = pool[i] as NodeId;
    reach = Math.max(reach, Math.abs(terrain.xOf(cell) - ax) + Math.abs(terrain.yOf(cell) - ay));
  }
  return gate.mayAllowNear?.(ax, ay, reach) ?? true;
}
