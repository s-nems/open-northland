import { Health, ownerOf, Settler, setFrostBlows, setVisualScale } from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { ruledUnitPool } from '../../match/strength-rules.js';
import { stageOf } from '../../readviews/index.js';
import type { MissionPass } from '../pass.js';
import { missionHumans } from '../targets.js';

/**
 * Our line, not the original's: every living grown member of group `humanId` takes a life pool of
 * `hitpoints` of his own, filled, as a person a map places with them starts; he heals up to it from
 * then on. A baby or a child keeps the pool of his stage, as at placing.
 */
export function setScriptedHumansHitpoints(pass: MissionPass, humanId: number, hitpoints: number): void {
  const { world } = pass;
  for (const e of bodiesOf(world, humanId)) {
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
  const { world } = pass;
  for (const e of bodiesOf(world, humanId)) setVisualScale(world, e, scalePct);
}

/** Our line, not the original's: the blows and shots of every living member of group `humanId` chill
 *  what they hit from now on, or no longer do. */
export function setScriptedHumansFrostBlows(pass: MissionPass, humanId: number, active: boolean): void {
  const { world } = pass;
  for (const e of missionHumans(world, humanId)) {
    if ((world.tryGet(e, Health)?.hitpoints ?? 0) > 0) setFrostBlows(world, e, active);
  }
}

/** The members of group `humanId` a line may give a body of their own: living, and grown. */
function bodiesOf(world: World, humanId: number): Entity[] {
  return missionHumans(world, humanId).filter((e) => {
    if ((world.tryGet(e, Health)?.hitpoints ?? 0) <= 0) return false;
    return world.has(e, Settler) && stageOf(world, e) === undefined;
  });
}
