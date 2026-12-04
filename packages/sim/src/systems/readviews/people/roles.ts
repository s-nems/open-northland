import type { ContentSet, MonsterRules } from '@open-northland/data';
import { Person } from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { isFighterJob, isHeroJob, isSoldierJob } from '../jobs.js';
import { declaresNoTrades } from '../tribes/civilizations.js';
import { monsterRulesOf } from '../tribes/monsters.js';
import { trySettlerIdentity } from './identity.js';

// What a settler is, asked of the settler and answered by the job it is played as; a rule that names a job
// it will take keeps the job-level predicates of `../jobs.ts`. False for an entity holding no `Settler`.

/** A soldier or a hero: a settler whose whole role is combat. */
export function isFighter(world: World, content: ContentSet, e: Entity): boolean {
  const identity = trySettlerIdentity(world, content, e);
  return identity !== undefined && isFighterJob(content, identity.jobType);
}

/** A trained soldier, armed or not; never a hero. */
export function isSoldier(world: World, content: ContentSet, e: Entity): boolean {
  const identity = trySettlerIdentity(world, content, e);
  return identity !== undefined && isSoldierJob(content, identity.jobType);
}

/** One of the named mission heroes. */
export function isHero(world: World, content: ContentSet, e: Entity): boolean {
  const identity = trySettlerIdentity(world, content, e);
  return identity !== undefined && isHeroJob(content, identity.jobType);
}

/** A person of a tribe that declares no trades: a monster, never a civilization's person. */
export function isMonster(world: World, content: ContentSet, e: Entity): boolean {
  const identity = trySettlerIdentity(world, content, e);
  return identity !== undefined && world.has(e, Person) && declaresNoTrades(content, identity.tribe);
}

/** The monster rules `e` fights and lives by, or undefined for anything but a monster. */
export function monsterRulesOfSettler(
  world: World,
  content: ContentSet,
  e: Entity,
): MonsterRules | undefined {
  const identity = trySettlerIdentity(world, content, e);
  return identity === undefined ? undefined : monsterRulesOf(content, identity.tribe);
}
