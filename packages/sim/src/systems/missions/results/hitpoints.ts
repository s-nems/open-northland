import { Health } from '../../../components/index.js';
import type { Entity } from '../../../ecs/world.js';
import { clearRepairedDamage, markShortPool } from '../../economy/repair.js';
import { risingFoundation } from '../goals/health.js';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';
import { missionHouses, missionVehicles } from '../targets.js';

/** The whole of a unit's hit points, in percent. */
const WHOLE_PCT = 100;
/** The fewest hit points a line that sets them leaves: setting never destroys. */
const LEAST_SET_HITPOINTS = 1;

/** `pct` percent of a pool of `max` hit points, rounded up, so `n` lines of `100 / n` percent take or
 *  give the whole pool. */
export function hitpointShareUp(max: number, pct: number): number {
  return Math.ceil((max * pct) / WHOLE_PCT);
}

/** What a line of ours that takes or gives `amount` takes from or gives a pool of `max`: the amount, or
 *  with `percent` that share of the pool ({@link hitpointShareUp}). */
export function hitpointsOf(max: number, amount: number, percent: true | undefined): number {
  return percent === true ? hitpointShareUp(max, amount) : amount;
}

type SetOp = Extract<MissionResultOp, { opcode: 'SetHousesHitpoints' | 'SetVehiclesHitpoints' }>;
type RepairOp = Extract<MissionResultOp, { opcode: 'RepairHouses' }>;

/**
 * Our lines: every living member of the group, a building standing or rising to its next level, or a
 * vehicle, is set to `amount` hit points, or with `percent` to that share of its full ones rounded down
 * as a placed building's `conditionPct` is; never above full nor below 1, so a line never destroys. A
 * foundation still rising keeps the pool its build gives it.
 */
export function setScriptedHitpoints(pass: MissionPass, op: SetOp): void {
  const members =
    op.opcode === 'SetHousesHitpoints'
      ? missionHouses(pass.world, op.objectId)
      : missionVehicles(pass.world, op.vehicleId);
  for (const e of members) {
    const health = livingPool(pass, e);
    if (health === undefined) continue;
    const wanted = op.percent === true ? Math.floor((health.max * op.amount) / WHOLE_PCT) : op.amount;
    settle(pass, e, health, Math.min(health.max, Math.max(LEAST_SET_HITPOINTS, wanted)));
  }
}

/**
 * Our line: every standing building of the group, an upgrade site included, gains `amount` hit points,
 * or with `percent` that share of its full ones rounded up ({@link hitpointShareUp}), up to full. A
 * foundation still rising is left to its build.
 */
export function repairScriptedHouses(pass: MissionPass, op: RepairOp): void {
  for (const e of missionHouses(pass.world, op.objectId)) {
    const health = livingPool(pass, e);
    if (health === undefined) continue;
    const added = hitpointsOf(health.max, op.amount, op.percent);
    settle(pass, e, health, Math.min(health.max, health.hitpoints + added));
  }
}

/** The pool of `e` a hit point line acts on: alive, and no foundation still rising. */
function livingPool(
  pass: MissionPass,
  e: Entity,
): { readonly hitpoints: number; readonly max: number } | undefined {
  const health = pass.world.tryGet(e, Health);
  if (health === undefined || health.hitpoints <= 0 || risingFoundation(pass.world, e)) return undefined;
  return health;
}

/** Give `e` `hitpoints`, marked for repair while short of full and unmarked once full. */
function settle(
  pass: MissionPass,
  e: Entity,
  health: { readonly hitpoints: number; readonly max: number },
  hitpoints: number,
): void {
  if (hitpoints === health.hitpoints) return;
  pass.world.mut(e, Health).hitpoints = hitpoints;
  if (hitpoints < health.max) markShortPool(pass.world, pass.ctx, e);
  else clearRepairedDamage(pass.world, e);
}
