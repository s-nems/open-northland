import { Equipment, Health } from '../../../components/index.js';
import { contentIndex } from '../../../core/content-index.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { MissionPass } from '../pass.js';
import type { MissionGoalOp } from '../script.js';
import { someMissionMember } from '../targets.js';

type CarryGoal = Extract<MissionGoalOp, { opcode: 'HumansCarryEquipment' }>;

/**
 * Our condition: some living member of group `humanId` carries `good` in the slot its equip class names,
 * any of his misc places for a carried good, or with `every` each living member does. A group with no
 * living member does not hold, and nobody carries a good no slot takes. Stops at the first member that
 * settles it, through the id index.
 */
export function groupCarriesEquipment(pass: MissionPass, op: CarryGoal): boolean {
  const { world } = pass;
  const category = contentIndex(pass.ctx.content).goods.get(op.good)?.equip?.category;
  if (category === undefined) return false;
  const carries = (e: Entity): boolean => {
    const equipment = world.tryGet(e, Equipment);
    if (equipment === undefined) return false;
    if (category === 'misc') return equipment.misc.some((slot) => slot?.goodType === op.good);
    return equipment[category]?.goodType === op.good;
  };
  if (op.every !== true)
    return someMissionMember(world, 'human', op.humanId, (e) => isLiving(world, e) && carries(e));
  return (
    someMissionMember(world, 'human', op.humanId, (e) => isLiving(world, e)) &&
    !someMissionMember(world, 'human', op.humanId, (e) => isLiving(world, e) && !carries(e))
  );
}

/** A person whose life pool is not drained: one the reaper has yet to take is no member here. */
function isLiving(world: World, e: Entity): boolean {
  return (world.tryGet(e, Health)?.hitpoints ?? 0) > 0;
}
