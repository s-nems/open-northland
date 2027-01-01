import { Female, TrainingOrder } from '../../../components/index.js';
import type { World } from '../../../ecs/world.js';
import { homeSettlers } from '../../ai-shared/home-roster.js';
import type { SystemContext } from '../../context.js';
import { isAdultSettler } from '../../family/eligibility.js';
import { isFighter } from '../../readviews/index.js';

/**
 * The working men a village needs to grow again (authored): the food and gatherer posts, filled first, and a
 * site's pair of builders. Basis: observed on battle_for_the_four_hills_multiplayer, a village left with four
 * posted them all and never built on, one with six did. A stricken village with fewer turns soldiers back
 * (`demobilize.ts`), and outside a raid the draft stops at the same number (`garrison.ts`), so a man it
 * turned back is not drafted straight again.
 */
export const WORKING_MEN_MIN = 6;

/** `player`'s grown men at home who are no fighters and not in a barracks drill to become one; a school
 *  pupil comes back to work. */
export function workingMen(world: World, ctx: SystemContext, player: number): number {
  let men = 0;
  for (const e of homeSettlers(world, ctx, player)) {
    if (world.has(e, Female) || !isAdultSettler(world, e)) continue;
    if (isFighter(world, ctx.content, e)) continue;
    const course = world.tryGet(e, TrainingOrder);
    if (course === undefined || course.lesson !== undefined) men++;
  }
  return men;
}
