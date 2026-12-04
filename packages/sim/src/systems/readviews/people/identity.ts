import type { ContentSet } from '@open-northland/data';
import { Settler, type SettlerIdentity } from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';

/**
 * The pair `e`'s content lookups key by: its tribe and the job it is played as in `content`. A settler
 * stores the job it is played as, so this is its own component, read without allocating.
 */
export function settlerIdentity(world: World, _content: ContentSet, e: Entity): SettlerIdentity {
  return world.get(e, Settler) as SettlerIdentity;
}

/** {@link settlerIdentity} of `e`, or undefined when `e` holds no {@link Settler}. */
export function trySettlerIdentity(
  world: World,
  _content: ContentSet,
  e: Entity,
): SettlerIdentity | undefined {
  return world.tryGet(e, Settler) as SettlerIdentity | undefined;
}

/** The job `e` is played as, or null for a settler without one. */
export function playedJobOf(world: World, content: ContentSet, e: Entity): number | null {
  return settlerIdentity(world, content, e).jobType;
}

/**
 * The identity of a job the caller names rather than a settler's own: a vehicle's crew, the civilian a
 * fallback clip is looked up as, a job a script or a table lists. Allocates; a hot caller keeps it.
 */
export function playedIdentity(tribe: number, jobType: number | null): SettlerIdentity {
  return { tribe, jobType } as SettlerIdentity;
}
