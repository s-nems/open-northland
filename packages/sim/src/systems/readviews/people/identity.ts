import { type ContentSet, isArmedClass } from '@open-northland/data';
import { Settler, type SettlerIdentity } from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { heldIdentity } from './facts.js';

export { playedIdentity } from './played-identity.js';

/**
 * The pair `e`'s content lookups key by: its tribe and the job it is played as in `content` (`foldSettler`).
 * A soldier is played as the class the good in his weapon slot arms; a civilian as the job of his stage and
 * sex, a hero as his hero's and a monster as its species'; anyone else as the job he stores, read as his own
 * component without allocating. A class, a staged, a hero's or a species' identity is shared per content,
 * so the read allocates nothing either.
 */
export function settlerIdentity(world: World, content: ContentSet, e: Entity): SettlerIdentity {
  return heldIdentity(world, content, e) ?? missingSettler(e);
}

/** {@link settlerIdentity} of `e`, or undefined when `e` holds no {@link Settler}. */
export function trySettlerIdentity(
  world: World,
  content: ContentSet,
  e: Entity,
): SettlerIdentity | undefined {
  return heldIdentity(world, content, e) ?? undefined;
}

/** The job `e` is played as, or null for a settler without one. */
export function playedJobOf(world: World, content: ContentSet, e: Entity): number | null {
  return settlerIdentity(world, content, e).jobType;
}

/** The armed class `e` is played as, which a class's post and a count of the class match; undefined for
 *  anyone not played as one. */
export function playedClass(world: World, content: ContentSet, e: Entity): number | undefined {
  const job = heldIdentity(world, content, e)?.jobType ?? null;
  return job !== null && isArmedClass(content, job) ? job : undefined;
}

/** Throws as `World.get` does for an entity without a {@link Settler}. */
function missingSettler(e: Entity): never {
  throw new Error(`entity ${e} has no component ${Settler.name}`);
}
