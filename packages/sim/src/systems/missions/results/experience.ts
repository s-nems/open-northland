import { Health, noteSettlerProgress, Settler, SettlerProgress } from '../../../components/index.js';
import {
  FIGHT_EXPERIENCE_FULL,
  FIGHT_EXPERIENCE_TYPE,
  fightUnitsOfPoints,
} from '../../progression/experience.js';
import { isHeroJob } from '../../readviews/index.js';
import type { MissionPass } from '../pass.js';
import { missionHumansInOwnBody } from '../targets.js';

/**
 * Our line, not the original's: every living member of group `humanId` holds `fightPoints` points of
 * fight experience from now on, as a person a map places with them starts; 0 takes it away. A hero
 * keeps his own, as the game gives a placed hero none. Points read from the map below none or past a
 * veteran's count as none or as a veteran's.
 */
export function setScriptedHumansFightExperience(
  pass: MissionPass,
  humanId: number,
  fightPoints: number,
): void {
  const { world, ctx } = pass;
  const units = fightUnitsOfPoints(Math.min(Math.max(fightPoints, 0), FIGHT_EXPERIENCE_FULL));
  for (const e of missionHumansInOwnBody(world, humanId)) {
    if ((world.tryGet(e, Health)?.hitpoints ?? 0) <= 0) continue;
    const progress = world.tryGet(e, SettlerProgress);
    const job = world.tryGet(e, Settler)?.jobType;
    if (progress === undefined || job === undefined || isHeroJob(ctx.content, job)) continue;
    const held = progress.experience.get(FIGHT_EXPERIENCE_TYPE.PERSONAL) ?? 0;
    if (held === units) continue;
    // A counter at zero holds no bucket, as one that never earned a point.
    const experience = world.mut(e, SettlerProgress).experience;
    if (units === 0) experience.delete(FIGHT_EXPERIENCE_TYPE.PERSONAL);
    else experience.set(FIGHT_EXPERIENCE_TYPE.PERSONAL, units);
    noteSettlerProgress(world, e);
  }
}
