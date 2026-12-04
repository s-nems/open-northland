import { Health, ownerOf, Settler, setVisualScale } from '../../../components/index.js';
import { contentIndex } from '../../../core/content-index.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { ContentContext } from '../../context.js';
import { ruledUnitPool } from '../../match/strength-rules.js';
import { mayTakeOwnBody } from '../../spawn/start-equipment.js';
import type { MissionPass } from '../pass.js';
import { missionHumans } from '../targets.js';

/**
 * Our line, not the original's: every living grown member of group `humanId` takes a life pool of
 * `hitpoints` of his own, filled, as a person a map places with them starts; he heals up to it from
 * then on. A baby or a child keeps the pool of his stage, as at placing.
 */
export function setScriptedHumansHitpoints(pass: MissionPass, humanId: number, hitpoints: number): void {
  const { world, ctx } = pass;
  for (const e of bodiesOf(world, ctx, humanId)) {
    const pool = ruledUnitPool(world, ownerOf(world, e), hitpoints);
    const health = world.get(e, Health);
    if (health.hitpoints === pool && health.max === pool) continue;
    const written = world.mut(e, Health);
    written.hitpoints = pool;
    written.max = pool;
  }
}

/**
 * Our line, not the original's: every living grown member of group `humanId` draws at `scalePct`
 * percent of his look's size from now on; full size gives him his look's own. A baby or a child keeps
 * the size of his stage, as at placing.
 */
export function setScriptedHumansScale(pass: MissionPass, humanId: number, scalePct: number): void {
  const { world, ctx } = pass;
  for (const e of bodiesOf(world, ctx, humanId)) setVisualScale(world, e, scalePct);
}

/** The members of group `humanId` a line may give a body of their own: living, and grown. */
function bodiesOf(world: World, ctx: ContentContext, humanId: number): Entity[] {
  const jobs = contentIndex(ctx.content).jobs;
  return missionHumans(world, humanId).filter((e) => {
    if ((world.tryGet(e, Health)?.hitpoints ?? 0) <= 0) return false;
    const job = world.tryGet(e, Settler)?.jobType;
    return job !== undefined && mayTakeOwnBody(job === null ? undefined : jobs.get(job)?.id);
  });
}
