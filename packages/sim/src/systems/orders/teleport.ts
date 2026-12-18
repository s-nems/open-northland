import { Position } from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import { type HalfCellNode, positionOfNode } from '../../nav/halfcell.js';
import type { SystemContext } from '../context.js';
import { crowdLandings } from '../movement/evict.js';
import { clearNavState } from '../movement/nav-state.js';
import { stepOut } from '../settlers/indoors.js';
import { sendUnit } from './movement.js';

/**
 * Put each human of `crowd` on its own node around the destination, nearest first, and hand it a walk
 * order to that node, so the planner takes the unit back from there. The order carries a player walk's
 * whole teardown: a guard's post moves to its landing, and a carrier sets its load down where it lands
 * rather than where it was lifted. Walking each to its own node rather than the shared point keeps a
 * crowd from closing back into one pile. A human aboard a vehicle has no position and stays put; when
 * the ground around is boxed in, the humans past the free nodes stand on the destination itself. The
 * destination needs no explicit reveal: the moved units' own eyes cover it on the next vision pass.
 * Approximation: a unit inside a non-interruptible clip finishes it where it no longer stands, because
 * the walk order parks behind that clip rather than cancelling it.
 */
export function teleportCrowd(
  world: World,
  ctx: SystemContext,
  crowd: readonly Entity[],
  point: HalfCellNode,
): void {
  const movers = crowd.filter((e) => world.has(e, Position));
  const terrain = ctx.terrain;
  const landings =
    terrain === undefined || !terrain.inBounds(point.hx, point.hy)
      ? []
      : crowdLandings(world, ctx, terrain, terrain.nodeAt(point.hx, point.hy), movers.length, 'land').map(
          (n) => terrain.coordsOf(n),
        );
  movers.forEach((e, i) => {
    const landing = landings[i];
    const node = landing === undefined ? point : { hx: landing.x, hy: landing.y };
    // Landing outdoors, so the marker that says it is inside a building goes with the old position.
    stepOut(world, e);
    const at = world.mut(e, Position);
    const centre = positionOfNode(node.hx, node.hy);
    at.x = centre.x;
    at.y = centre.y;
    // The route it was walking points back at where it came from, so it goes before anything re-aims.
    clearNavState(world, e);
    sendUnit(world, ctx, e, node.hx, node.hy);
  });
}

/** {@link teleportCrowd} for one human. */
export function teleportHuman(world: World, ctx: SystemContext, e: Entity, point: HalfCellNode): void {
  teleportCrowd(world, ctx, [e], point);
}
