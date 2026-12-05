import type { ContentSet } from '@open-northland/data';
import { Age, addPerson, Female, Health, Owner, Position, Settler } from '../../components/index.js';
import { fx } from '../../core/fixed.js';
import type { PersonalNames } from '../../core/personal-names.js';
import type { Entity, World } from '../../ecs/world.js';
import { settleIn } from '../family/households.js';
import { CIVILIST_JOB } from '../lifecycle/ageclass.js';
import { ruledUnitPool } from '../match/strength-rules.js';
import { stampDefaultStance } from '../orders/index.js';
import { playedJobOf } from '../readviews/index.js';
import { HUMAN_HITPOINTS } from './settlers.js';

/**
 * Assemble a newborn of the ordered `sex` at its mother's door, a baby of the civilian's profession, of
 * his mother's people and membership.
 * Deliberately not a `createSettler` call: it rolls no RNG (a birth must not perturb the seeded stream),
 * takes its sex from the parents' order, and starts on the full {@link HUMAN_HITPOINTS} pool every person
 * carries, sized by its seat's hitpoint rule.
 * It emits nothing, and the stamp order is hash-significant.
 */
export function spawnNewborn(
  world: World,
  content: ContentSet,
  mother: Entity,
  home: Entity,
  sex: 'female' | 'male',
  names: PersonalNames,
  tick: number,
): Entity {
  const p = world.get(mother, Position); // she stands at the door she entered by, so the baby appears there
  const baby = world.create();
  world.add(baby, Position, { x: p.x, y: p.y });
  const { tribe, membership } = world.get(mother, Settler);
  addPerson(world, baby, {
    tribe,
    jobType: CIVILIST_JOB,
    ...(membership === undefined ? {} : { membership }),
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  if (sex === 'female') world.add(baby, Female, { female: true });
  names.assign(world, baby, tribe, sex);
  world.add(baby, Age, { ticks: 0, asOf: null, stage: 'baby' });
  const owner = world.tryGet(mother, Owner)?.player;
  const hitpoints = ruledUnitPool(world, owner, HUMAN_HITPOINTS);
  world.add(baby, Health, { hitpoints, max: hitpoints });
  if (owner !== undefined) {
    world.add(baby, Owner, { player: owner });
    stampDefaultStance(world, content, baby, playedJobOf(world, content, baby));
  }
  settleIn(world, baby, home, tick);
  return baby;
}
