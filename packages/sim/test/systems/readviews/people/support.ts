import { addPerson, addWildlife } from '../../../../src/components/index.js';
import { fx } from '../../../../src/core/fixed.js';
import type { Entity, World } from '../../../../src/ecs/world.js';

const VIKING = 1;
/** The fixture bear's tribe. */
const ANIMAL_TRIBE = 10;

/** A Viking person of `jobType`, needs at zero. */
export function personOf(world: World, jobType: number | null, tribe = VIKING): Entity {
  const e = world.create();
  const zero = fx.fromInt(0);
  addPerson(world, e, { tribe, jobType, hunger: zero, fatigue: zero, piety: zero, enjoyment: zero });
  return e;
}

export function beastOf(world: World): Entity {
  const e = world.create();
  addWildlife(world, e, ANIMAL_TRIBE);
  return e;
}
