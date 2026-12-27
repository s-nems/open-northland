import {
  Age,
  AnimalForm,
  CurrentAtomic,
  chatAtomicRunning,
  IdleStand,
  inPastimeChat,
  MoveGoal,
  ownerOf,
  Position,
  Resting,
} from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { nodeHxOfPosition, nodeHyOfPosition } from '../../../nav/halfcell.js';
import type { TerrainGraph } from '../../../nav/terrain/index.js';
import type { System, SystemContext } from '../../context.js';
import { personJobOf, settlerIdentity } from '../../readviews/index.js';
import { navigationLimitFor } from '../../signposts/index.js';
import { endChat } from '../../social/index.js';
import { cutOffCheckDue } from '../drives/cut-off.js';
import { checkCutOff, planAdult, planChild, plannerContextOf, planShelterRung } from '../drives/ladder.js';
import { dispatchAssistantGrants } from './assistant-grants.js';
import { waitsHoldOnBeat, waitsIdle, wakeIdle } from './idle-replan.js';
import { navigationPlanner } from './navigation.js';
import { beginPlannerPass } from './pass.js';
import { dispatchRecruitArming } from './recruit-arming.js';
import { keepsWaitInside, releaseStaleIntent, takesCoverFrom } from './replan.js';
import { sweepOrder } from './sweep.js';

/** The atomic pass runs before {@link navigationPlanner}, so a goal it sets is routed in the same tick
 *  rather than stalling for one. */
export const plannerSystem: System = (world, ctx) => {
  if (ctx.terrain === undefined) return; // mapless sim: no cells to navigate over
  atomicPlanner(world, ctx, ctx.terrain);
  navigationPlanner(world, ctx.terrain);
};

/** Sweep the settlers that can act through the drive ladder, sharing one {@link beginPlannerPass} snapshot. */
function atomicPlanner(world: World, ctx: SystemContext, terrain: TerrainGraph): void {
  const pass = beginPlannerPass(world, ctx, terrain);
  // The assistant's errands are stamped before the sweep, so a dispatched settler is planned onto its
  // fetch the same tick; arming first, so a recruit's weapon outranks its pair of boots.
  dispatchRecruitArming(pass);
  dispatchAssistantGrants(pass);
  // A seat's cut-off check tick also visits its idlers that check may act for: a standing one off its
  // beat runs only that check, a short-beat stand its whole ladder.
  const sweep = sweepOrder(
    world,
    ctx.content,
    pass.shelters,
    ctx.tick,
    (owner) => cutOffCheckDue(ctx, owner),
    pass.shelterRoom,
  );
  for (let e = sweep.next(); e !== undefined; e = sweep.next()) {
    if (world.has(e, AnimalForm)) continue;
    const idleWait = waitsIdle(world, ctx.tick, e);
    if (idleWait && keepsWaitInside(world, ctx, pass.shelters, pass.shelterRoom, e)) continue;
    // Between its beats an idler runs only the shelter rung, and only when an alarm may draw it. One
    // still inside a building runs its whole ladder: an alarm with a place left draws it from its wait
    // there, or the wait no longer holds; a hold waited out on the beat keeps it inside instead. Read
    // before the release, which may step it out.
    const offBeat = idleWait && (!world.has(e, Resting) || waitsHoldOnBeat(world, e));
    // A busy settler plays its intent out, and is no longer idle; the rest shed what the previous plan
    // left before re-planning.
    if (!releaseStaleIntent(world, ctx, e, pass.farmClaims, pass.supply, pass.shelters, pass.front)) {
      wakeIdle(world, e);
      continue;
    }
    // The job of its stage and sex, whose atomics its ladder runs: a woman's is her own, not the civilian's.
    const jobType = personJobOf(world, ctx.content, e);
    if (jobType === null) continue; // an unemployed settler has no job atomics to run
    const settler = settlerIdentity(world, ctx.content, e);
    // A settler still growing up carries its stage in its Age.
    if (world.has(e, Age)) {
      planChild(pass, e, settler);
    } else {
      if (
        offBeat &&
        !(takesCoverFrom(world, ctx.content, e, pass.shelters) && planShelterRung(pass, e, settler))
      ) {
        // Still standing, so it keeps any lost-way mark; the idle tail's seat-reach check keeps its cadence.
        if (world.get(e, IdleStand).standing && cutOffCheckDue(ctx, ownerOf(world, e))) {
          const p = world.get(e, Position);
          const here = terrain.nodeAtClamped(nodeHxOfPosition(p.x, p.y), nodeHyOfPosition(p.x, p.y));
          const limit = navigationLimitFor(world, ctx.content, terrain, e);
          checkCutOff(pass, plannerContextOf(pass, e, settler, jobType, here, limit));
        }
        continue;
      }
      if (!offBeat) planAdult(pass, e, settler, jobType);
      pass.idle.settle(world, e);
      if (inPastimeChat(world, e) && tookAction(world, e)) endChat(world, ctx.tick, e); // frees the partner too
    }
  }
}

/** Whether the ladder just gave a pastime chatter something to do: a walk, or a clip other than its
 *  chat's. A rung that only keeps it standing (a builder waiting at its site, a worker loitering by the
 *  door) leaves the chat running. */
function tookAction(world: World, e: Entity): boolean {
  return world.has(e, MoveGoal) || (world.has(e, CurrentAtomic) && !chatAtomicRunning(world, e));
}
