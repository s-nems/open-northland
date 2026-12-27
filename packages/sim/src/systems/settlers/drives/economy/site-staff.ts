import { Building, JobAssignment, UnderConstruction } from '../../../../components/index.js';
import type { Entity } from '../../../../ecs/world.js';
import { jobNeedsFinishedWorkHouse } from '../../../readviews/index.js';
import { atOrWalk } from '../../atomics/start.js';
import { type PlannerContext, planRank } from '../../planner/context.js';
import type { PlannerSpacing } from '../../planner/spacing.js';
import { claimWorkCell, deStackIdle } from '../spacing.js';
import { fetchNeededMaterial } from './site-supply.js';

/**
 * SITE STAFF - a worker posted to a building that is still going up hauls its construction bill, then
 * waits at it, without changing trade or employment. The same help applies during an upgrade.
 * A trade that needs no finished house ({@link jobNeedsFinishedWorkHouse}: the hunter) keeps to its own
 * work instead.
 *
 * Source basis: authored project rule, since the original has no pre-completion staff to observe.
 */
export function planSiteStaff(
  plan: PlannerContext,
  spacing: PlannerSpacing,
  hx: number,
  hy: number,
): boolean {
  const { world, ctx, terrain, entity: e, here } = plan;
  if (!jobNeedsFinishedWorkHouse(ctx.content, plan.jobType)) return false;
  const site = boundConstructionSite(plan);
  if (site === null) return false;
  if (fetchNeededMaterial(plan, spacing, site)) return true;
  const stand = claimWorkCell(world, terrain, e, here, site, spacing, planRank(plan));
  if (stand === null) deStackIdle(world, ctx, terrain, e, hx, hy, spacing);
  else atOrWalk(world, e, here, stand, () => {});
  return true;
}

/** The settler's bound workplace while it is still a construction site, else null. */
export function boundConstructionSite(plan: PlannerContext): Entity | null {
  const { world, entity } = plan;
  const workplace = world.tryGet(entity, JobAssignment)?.workplace;
  if (workplace === undefined || !world.has(workplace, UnderConstruction)) return null;
  return world.has(workplace, Building) ? workplace : null;
}
