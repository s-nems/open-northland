import { workSlowdownFactor } from '../../components/index.js';
import type { World } from '../../ecs/world.js';

// The host's work slowdown match rule, which the original does not have: at factor N, work takes N times
// as long at the normal animation speed. A gatherer lands N times the strokes on a unit and a fisher N
// times the casts on a catch, a workshop plays each batch's clip N times over, and the clocks that grow
// fields, bushes and trees, regrow felled trees and picked mushrooms, breed fish, refill wells and hives
// and raise owned young animals run N times slower. A unit still wears the tool and trains the worker as often
// as in the standard game. Walking, hauling, building, repair, eating, sleeping, fighting, school and
// wild animals keep their pace.

/** The strokes a unit takes under the work slowdown, `strokes` being the standard count. */
export function slowedStrokes(world: World, strokes: number): number {
  return strokes * workSlowdownFactor(world);
}

/** Whether the stroke a count of `strokes` stands at wears the worker's tool: one stroke in N, so a unit
 *  wears tools as often as at the standard count. The count reads zero once the unit is done. On a node
 *  two gatherers share, the wear falls on whoever lands those strokes. */
export function strokeWearsTool(world: World, strokes: number): boolean {
  return strokes % workSlowdownFactor(world) === 0;
}

/** A work span or period of `ticks` in the standard game, stretched by the work slowdown. */
export function slowedTicks(world: World, ticks: number): number {
  return ticks * workSlowdownFactor(world);
}

/** How many times a workshop batch plays its clip before it completes: once in the standard game. */
export function batchPlays(world: World): number {
  return workSlowdownFactor(world);
}
