import type { ContentSet } from '@open-northland/data';
import { Hero, Monster } from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { FIGHTER_ROLE, heldRoles, SOLDIER_ROLE } from './facts.js';

export { monsterFights } from './facts.js';

// What a settler is, asked of the settler; a rule that names a job it will take keeps the job-level
// predicates of `../jobs.ts`. False for an entity holding no `Settler`. A role reads the stored job, not
// the one it is played as: a weapon plays a soldier as a class of his own profession, which keeps the
// profession's role, and the hot combat reads skip the weapon. A hero is the one person holding `Hero`
// and a monster the one holding `Monster`, so one store probe answers either without the content. A
// monster holds no profession: its species' `fights` makes it a fighter and counts it as a soldier.

/** A soldier, a hero or a monster of a species that fights: a settler whose whole role is combat. */
export function isFighter(world: World, content: ContentSet, e: Entity): boolean {
  return (heldRoles(world, content, e) & FIGHTER_ROLE) !== 0;
}

/** A trained soldier, armed or not, or a monster of a species that fights, which the original counts as
 *  one; never a hero. */
export function isSoldier(world: World, content: ContentSet, e: Entity): boolean {
  return (heldRoles(world, content, e) & SOLDIER_ROLE) !== 0;
}

/** One of the named mission heroes. */
export function isHero(world: World, e: Entity): boolean {
  return world.has(e, Hero);
}

/** A monster: a person of a species, who holds no profession. */
export function isMonster(world: World, e: Entity): boolean {
  return world.has(e, Monster);
}
