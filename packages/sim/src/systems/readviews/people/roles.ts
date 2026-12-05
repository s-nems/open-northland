import type { ContentSet, MonsterRules } from '@open-northland/data';
import { Hero, Person, Settler } from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { isFighterJob, isSoldierJob } from '../jobs.js';
import { declaresNoTrades } from '../tribes/civilizations.js';
import { monsterRulesOf } from '../tribes/monsters.js';

// What a settler is, asked of the settler; a rule that names a job it will take keeps the job-level
// predicates of `../jobs.ts`. False for an entity holding no `Settler`. A role reads the stored job, not
// the one it is played as: a weapon plays a soldier as a class of his own profession, which keeps the
// profession's role, and the hot combat reads skip the weapon. A hero is the one person holding `Hero`,
// which comes with the hero profession, so one store probe answers it without the content.

/** A soldier or a hero: a settler whose whole role is combat. */
export function isFighter(world: World, content: ContentSet, e: Entity): boolean {
  const settler = world.tryGet(e, Settler);
  return settler !== undefined && isFighterJob(content, settler.jobType);
}

/** A trained soldier, armed or not; never a hero. */
export function isSoldier(world: World, content: ContentSet, e: Entity): boolean {
  const settler = world.tryGet(e, Settler);
  return settler !== undefined && isSoldierJob(content, settler.jobType);
}

/** One of the named mission heroes. */
export function isHero(world: World, e: Entity): boolean {
  return world.has(e, Hero);
}

/** A person of a tribe that declares no trades: a monster, never a civilization's person. */
export function isMonster(world: World, content: ContentSet, e: Entity): boolean {
  const settler = world.tryGet(e, Settler);
  return settler !== undefined && world.has(e, Person) && declaresNoTrades(content, settler.tribe);
}

/** The monster rules `e` fights and lives by, or undefined for anything but a monster. */
export function monsterRulesOfSettler(
  world: World,
  content: ContentSet,
  e: Entity,
): MonsterRules | undefined {
  const settler = world.tryGet(e, Settler);
  return settler === undefined ? undefined : monsterRulesOf(content, settler.tribe);
}
