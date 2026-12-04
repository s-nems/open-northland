import { Settler } from '../../src/components/index.js';
import type { Entity } from '../../src/ecs/world.js';
import type { NodeId } from '../../src/nav/terrain/index.js';
import type { Simulation } from '../../src/simulation.js';
import { settlerIdentity } from '../../src/systems/readviews/index.js';
import { plannerContextOf } from '../../src/systems/settlers/drives/ladder.js';
import type { PlannerContext } from '../../src/systems/settlers/planner/context.js';
import { beginPlannerPass, type PlannerPass } from '../../src/systems/settlers/planner/pass.js';
import { ctxOf } from './context.js';

/** A fresh planner pass and the context the ladder would hand adult `e` standing on `here`, unconfined. */
export function plannerContextAt(
  sim: Simulation,
  e: Entity,
  here: NodeId,
): { readonly pass: PlannerPass; readonly plan: PlannerContext } {
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('missing terrain');
  const jobType = sim.world.get(e, Settler).jobType;
  if (jobType === null) throw new Error('settler without a trade');
  const pass = beginPlannerPass(sim.world, ctxOf(sim), terrain);
  const settler = settlerIdentity(sim.world, sim.content, e);
  return { pass, plan: plannerContextOf(pass, e, settler, jobType, here, null) };
}
