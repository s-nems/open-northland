import { isAnimalForm } from '../../../components/index.js';
import {
  mayTurnIntoAnimal,
  mayTurnIntoPerson,
  turnAnimalIntoPerson,
  turnPersonIntoAnimal,
} from '../../settlers/shapeshift.js';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';
import { isLiving, missionAnimals, missionHumans } from '../targets.js';

/** Turn every living adult person of group `humanId` into an animal, or with `monster` a monster, of
 *  `species`; one already transformed, too young, indoors or in a vehicle is skipped. */
export function turnScriptedHumansIntoAnimals(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: 'TurnHumansIntoAnimals' }>,
): void {
  const { world, ctx } = pass;
  for (const e of missionHumans(world, op.humanId)) {
    if (!isLiving(world, e) || !mayTurnIntoAnimal(world, ctx, e, op.tribe, op.monster === true)) continue;
    turnPersonIntoAnimal(world, ctx, e, op.tribe, op.monster === true);
  }
}

/** Return every living member of animal group `objectId` that is a person in animal form; ordinary
 *  animals are ignored. */
export function turnScriptedAnimalsIntoHumans(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: 'TurnAnimalsIntoHumans' }>,
): void {
  const { world, ctx } = pass;
  for (const e of missionAnimals(world, op.objectId)) {
    if (!isAnimalForm(world, e) || !mayTurnIntoPerson(world, e)) continue;
    turnAnimalIntoPerson(world, ctx, e);
  }
}
