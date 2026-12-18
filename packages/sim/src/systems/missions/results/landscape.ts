import { landscapeTopologyRevision } from '../../../components/landscape.js';
import type { Entity } from '../../../ecs/world.js';
import type { HalfCellNode } from '../../../nav/halfcell.js';
import type { LandscapeRemovalGroup, NodeId, TerrainGraph } from '../../../nav/terrain/index.js';
import { translatedCells } from '../../footprint/geometry.js';
import { dynamicBlockOverlay } from '../../footprint/index.js';
import {
  placementWalkCells,
  removeScriptedLandscapes,
  removeScriptedLandscapesOfType,
  scriptLandscapeLevel,
  setBuildForbidden,
  setLandscape,
  setScriptedLandscape,
  setVertexColors,
} from '../../landscape/edits.js';
import { forgetRouteFailures, invalidateLandscapeRoutes } from '../../landscape/routes.js';
import { landscapeTypes } from '../../landscape/view.js';
import { evictSettlersFromCells } from '../../movement/evict.js';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';

type RemovalOp = Extract<
  MissionResultOp,
  {
    opcode:
      | 'RemoveLandscape'
      | 'RemoveLandscapesInArea'
      | 'RemoveFXWaveLandscapeInArea'
      | 'RemoveFXSmokeLandscapeInArea'
      | 'RemoveBlockerLandscapeInArea'
      | 'RemoveFX1LandscapeInArea'
      | 'RemoveFX2LandscapeInArea';
  }
>;

/** The landscape group a removal is limited to; the two plain removals take every group. */
const REMOVAL_GROUPS: Readonly<Record<RemovalOp['opcode'], LandscapeRemovalGroup | undefined>> = {
  RemoveLandscape: undefined,
  RemoveLandscapesInArea: undefined,
  RemoveFXWaveLandscapeInArea: 'wave',
  RemoveFXSmokeLandscapeInArea: 'smoke',
  RemoveBlockerLandscapeInArea: 'blocker',
  RemoveFX1LandscapeInArea: 'fx1',
  RemoveFX2LandscapeInArea: 'fx2',
};

type LandscapeOp = Extract<
  MissionResultOp,
  {
    opcode:
      | 'SetLandscape'
      | 'RemoveLandscape'
      | 'RemoveLandscapesInArea'
      | 'RemoveFXWaveLandscapeInArea'
      | 'RemoveFXSmokeLandscapeInArea'
      | 'RemoveBlockerLandscapeInArea'
      | 'RemoveFX1LandscapeInArea'
      | 'RemoveFX2LandscapeInArea'
      | 'RemoveLandscapeTypeInArea'
      | 'SetHouseBuildForbiddenArea'
      | 'SetVertexColor'
      | 'SetVertexColorOnLand';
  }
>;

export function editScriptedLandscape(pass: MissionPass, mission: number, op: LandscapeOp): void {
  const terrain = pass.ctx.terrain;
  if (terrain === undefined) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  // A tint's disc is clamped to the map, so its point may lie off it (`setVertexColors`).
  if (op.opcode === 'SetVertexColor' || op.opcode === 'SetVertexColorOnLand') {
    if (
      !setVertexColors(
        pass.world,
        terrain,
        op.point,
        op.range,
        op.amount,
        op.opcode === 'SetVertexColorOnLand',
      )
    ) {
      pass.reportFailed(mission, op.opcode);
      return;
    }
    pass.ctx.events.emit({ kind: 'missionVertexColor' });
    return;
  }
  if (!terrain.inBounds(op.point.hx, op.point.hy)) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  if (op.opcode === 'SetHouseBuildForbiddenArea') {
    setBuildForbidden(pass.world, terrain, op.point, op.range, op.flag);
    return;
  }
  if (terrain.landscapes === undefined) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  const onResourceRemoved = (entity: Entity): void =>
    pass.ctx.events.emit({ kind: 'missionLandscapeResourceRemoved', entity });
  if (op.opcode === 'SetLandscape') {
    const type = landscapeTypes(terrain).get(op.landscape);
    const level = type === undefined ? op.level : scriptLandscapeLevel(type, op.level);
    const laid = layWith(pass, terrain, op.point, op.landscape, level, () =>
      setScriptedLandscape(
        pass.world,
        pass.ctx,
        op.point,
        op.landscape,
        op.level,
        op.flag,
        onResourceRemoved,
      ),
    );
    if (!laid) pass.reportFailed(mission, op.opcode);
    return;
  }
  const revision = landscapeTopologyRevision(pass.world);
  let opened: NodeId[];
  if (op.opcode === 'RemoveLandscapeTypeInArea') {
    if (!landscapeTypes(terrain).has(op.landscape)) {
      pass.reportFailed(mission, op.opcode);
      return;
    }
    const area = op.wholeMap ? undefined : { point: op.point, range: op.range };
    opened = removeScriptedLandscapesOfType(
      pass.world,
      pass.ctx,
      terrain,
      op.landscape,
      area,
      onResourceRemoved,
    );
  } else {
    opened = removeScriptedLandscapes(
      pass.world,
      pass.ctx,
      terrain,
      op.point,
      removalRange(op),
      REMOVAL_GROUPS[op.opcode],
      onResourceRemoved,
    );
  }
  const freed = freedThisPass(pass);
  for (const node of opened) freed.add(node);
  // A removal only opens cells, so no route has to be planned again.
  announceLandscapeChange(pass, terrain, revision, []);
}

/**
 * Lay one landscape object, a script chest included, and send routes back to the planner only when
 * it closes a cell that was open when the pass began: replacing an object with one of the same shape,
 * in one result or by removing it and laying it again in the same pass, closes none.
 */
export function layScriptedLandscape(
  pass: MissionPass,
  terrain: TerrainGraph,
  point: HalfCellNode,
  typeId: number,
  level: number,
): boolean {
  return layWith(pass, terrain, point, typeId, level, () =>
    setLandscape(pass.world, pass.ctx, point, typeId, level) ? [] : null,
  );
}

/** {@link layScriptedLandscape} through `lay`, which returns null when refused or the walk nodes its
 *  removals of other placements freed. */
function layWith(
  pass: MissionPass,
  terrain: TerrainGraph,
  point: HalfCellNode,
  typeId: number,
  level: number,
  lay: () => readonly NodeId[] | null,
): boolean {
  const freed = freedThisPass(pass);
  const openBefore = openCellsOf(pass, point, typeId, level).filter((node) => !freed.has(node));
  const revision = landscapeTopologyRevision(pass.world);
  const opened = lay();
  if (opened === null) return false;
  for (const node of opened) freed.add(node);
  announceLandscapeChange(pass, terrain, revision, openBefore);
  return true;
}

/** At the end of a pass: when a cell its removals opened is still open, a goal a settler gave up on
 *  may be reachable now. A pass that lays the same shape back, a pressure plate's loop, opens none. */
export function settleLandscapePass(pass: MissionPass): void {
  const terrain = pass.ctx.terrain;
  if (terrain === undefined || pass.landscapeFreed === undefined || pass.landscapeFreed.size === 0) return;
  const blocked = dynamicBlockOverlay(pass.world, pass.ctx, terrain);
  for (const node of pass.landscapeFreed) {
    if (!blocked.has(node)) {
      forgetRouteFailures(pass.world, terrain);
      return;
    }
  }
}

function freedThisPass(pass: MissionPass): Set<NodeId> {
  pass.landscapeFreed ??= new Set();
  return pass.landscapeFreed;
}

/** Tell the planner and the display that the topology moved, if it did. Freed nodes do not
 *  invalidate an existing route; a newly blocked one can cross it, whether it came from the landscape
 *  layer or a resource-backed chest or deposit, and moves off the settlers on it or sealed in beside it,
 *  as a grown tree does. Approximation: the original's handling of a lay over a standing settler is
 *  unobserved. */
function announceLandscapeChange(
  pass: MissionPass,
  terrain: TerrainGraph,
  revision: number,
  openBefore: readonly NodeId[],
): void {
  if (revision === landscapeTopologyRevision(pass.world)) return;
  const blocked = dynamicBlockOverlay(pass.world, pass.ctx, terrain);
  const closed = new Set(openBefore.filter((node) => blocked.has(node)));
  if (closed.size > 0) {
    invalidateLandscapeRoutes(pass.world, terrain, closed);
    evictSettlersFromCells(pass.world, pass.ctx, terrain, closed, 'move');
  }
  pass.ctx.events.emit({ kind: 'missionLandscapeChanged' });
}

/** The walk cells a placement of `typeId` at `level` on `point` would stamp that nothing blocks yet. */
function openCellsOf(pass: MissionPass, point: HalfCellNode, typeId: number, level: number): NodeId[] {
  const terrain = pass.ctx.terrain;
  const type = terrain === undefined ? undefined : landscapeTypes(terrain).get(typeId);
  if (terrain === undefined || type === undefined) return [];
  const blocked = dynamicBlockOverlay(pass.world, pass.ctx, terrain);
  return translatedCells(
    terrain,
    placementWalkCells(pass.ctx.content, type, level),
    point.hx,
    point.hy,
  ).filter((node) => !blocked.has(node));
}

/** The hexagon radius a removal clears: `RemoveLandscapesInArea` stops one ring short of its `range`
 *  while the group removals include the ring at `range` (reading). */
function removalRange(op: RemovalOp): number {
  if (!('range' in op)) return 0;
  return op.opcode === 'RemoveLandscapesInArea' ? Math.max(0, op.range - 1) : op.range;
}
