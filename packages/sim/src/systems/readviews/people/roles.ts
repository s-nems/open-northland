import type { ContentSet } from '@open-northland/data';
import { Hero, Monster, Settler, type SettlerView } from '../../../components/index.js';
import { contentIndex } from '../../../core/content-index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { isFighterJob, isSoldierJob } from '../jobs.js';

// What a settler is, asked of the settler; a rule that names a job it will take keeps the job-level
// predicates of `../jobs.ts`. False for an entity holding no `Settler`. A role reads the stored job, not
// the one it is played as: a weapon plays a soldier as a class of his own profession, which keeps the
// profession's role, and the hot combat reads skip the weapon. A hero is the one person holding `Hero`
// and a monster the one holding `Monster`, so one store probe answers either without the content. A
// monster holds no profession: its species' `fights` makes it a fighter and counts it as a soldier.

/** A soldier, a hero or a monster of a species that fights: a settler whose whole role is combat. */
export function isFighter(world: World, content: ContentSet, e: Entity): boolean {
  const settler = world.tryGet(e, Settler);
  return settler !== undefined && settlerFights(world, content, e, settler, isFighterJob);
}

/** A trained soldier, armed or not, or a monster of a species that fights, which the original counts as
 *  one; never a hero. */
export function isSoldier(world: World, content: ContentSet, e: Entity): boolean {
  const settler = world.tryGet(e, Settler);
  return settler !== undefined && settlerFights(world, content, e, settler, isSoldierJob);
}

/** One of the named mission heroes. */
export function isHero(world: World, e: Entity): boolean {
  return world.has(e, Hero);
}

/** A monster: a person of a species, who holds no profession. */
export function isMonster(world: World, e: Entity): boolean {
  return world.has(e, Monster);
}

/** Whether the species of monster `e` fights; false for anyone but a monster. */
export function monsterFights(world: World, content: ContentSet, e: Entity): boolean {
  const species = world.tryGet(e, Monster)?.species;
  return species !== undefined && contentIndex(content).species.get(species)?.fights === true;
}

/** `band` of the settler's profession, else whether its species fights. */
function settlerFights(
  world: World,
  content: ContentSet,
  e: Entity,
  settler: SettlerView,
  band: (content: ContentSet, jobType: number | null) => boolean,
): boolean {
  return settler.jobType !== null ? band(content, settler.jobType) : monsterFights(world, content, e);
}
