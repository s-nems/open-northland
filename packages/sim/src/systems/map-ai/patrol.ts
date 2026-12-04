import { hexDistanceBetween, MAP_AI_TICKS_PER_SECOND, type MapAiTask } from '@open-northland/data';
import {
  AttackOrder,
  Engagement,
  type MapAiPatrolLeg,
  type MapAiSoldierRecord,
  type MapAiTaskRecord,
} from '../../components/index.js';
import type { World } from '../../ecs/world.js';
import { anchorNodeOf } from '../ai-shared/node-geometry.js';

type Patrol = Extract<MapAiTask, { kind: 'patrol' }>;

/** How near its point a patrolling man counts as there, in map points (authored: a band of a dozen
 *  stands about this close round the goal of an attack-move). */
export const PATROL_ARRIVE_POINTS = 8;
const SECONDS_PER_MINUTE = 60;
/** How long a band walks towards one point before it goes on to the next, so a point it cannot reach
 *  holds up no round (authored). */
const PATROL_LEG_MINUTES = 3;
export const PATROL_LEG_TICKS = PATROL_LEG_MINUTES * SECONDS_PER_MINUTE * MAP_AI_TICKS_PER_SECOND;

/** The point a patrol's band walks to or stands at now. */
export function patrolPoint(def: Patrol, record: MapAiTaskRecord | undefined): { hx: number; hy: number } {
  const point = def.points[record?.patrol?.point ?? 0] ?? def.points[0];
  // The lowered schema holds at least one point.
  if (point === undefined) throw new RangeError('patrol: the task names no point');
  return { hx: point.x, hy: point.y };
}

/**
 * Move each holding `patrol` task's band along its round: it sets out for its first point when the task
 * first holds, and once every man of it stands within {@link PATROL_ARRIVE_POINTS} of the point or fights
 * on the way, or {@link PATROL_LEG_TICKS} passed, it stands there for the task's pause and sets out for
 * the next point, after the last for the first. A task without a band, or not holding, keeps its place
 * on the round. Costs the seat's listed soldiers per holding patrol.
 */
export function walkPatrols(
  world: World,
  tick: number,
  defs: readonly MapAiTask[],
  records: readonly MapAiTaskRecord[],
  soldiers: readonly MapAiSoldierRecord[],
): void {
  defs.forEach((def, i) => {
    const record = records[i];
    if (record === undefined || def.kind !== 'patrol' || record.priority === 0) return;
    record.patrol ??= { point: 0, since: tick, resumeAt: null };
    const leg = record.patrol;
    if (leg.resumeAt !== null) {
      if (tick >= leg.resumeAt) setOut(leg, def, tick);
      return;
    }
    const band = soldiers.filter((soldier) => soldier.task === i);
    // The leg's clock starts with the band it times.
    if (band.length === 0) {
      leg.since = tick;
      return;
    }
    if (!arrived(world, band, patrolPoint(def, record)) && tick - leg.since < PATROL_LEG_TICKS) return;
    if (def.pauseTicks > 0) leg.resumeAt = tick + def.pauseTicks;
    else setOut(leg, def, tick);
  });
}

function setOut(leg: MapAiPatrolLeg, def: Patrol, tick: number): void {
  leg.point = (leg.point + 1) % def.points.length;
  leg.since = tick;
  leg.resumeAt = null;
}

/** Whether every man of `band` on the map stands within reach of `point` or fights, one at least there. */
function arrived(
  world: World,
  band: readonly MapAiSoldierRecord[],
  point: { hx: number; hy: number },
): boolean {
  let there = 0;
  for (const { entity } of band) {
    const at = anchorNodeOf(world, entity);
    if (at === null) continue;
    if (hexDistanceBetween(at.hx, at.hy, point.hx, point.hy) <= PATROL_ARRIVE_POINTS) there++;
    else if (!world.has(entity, Engagement) && !world.has(entity, AttackOrder)) return false;
  }
  return there > 0;
}
