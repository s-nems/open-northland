import type { ContentSet } from '@open-northland/data';
import { Health } from '../../components/index.js';
import { contentIndex } from '../../core/content-index.js';
import type { Entity, World } from '../../ecs/world.js';

/** Original default; a monster's own pool is its species', and an authored spawn may override its
 *  initial pool. */
export const HUMAN_HITPOINTS = 5000;

/** The pool a person starts with: the map's person override when the content holds one, else the
 *  common person's. */
export function personHitpoints(content: ContentSet): number {
  return (
    content.tribes.find((tribe) => tribe.kind === 'civilization' && tribe.hitpoints !== undefined)
      ?.hitpoints ?? HUMAN_HITPOINTS
  );
}

/** The pool a person starts with: a monster of `species` (`species[].typeId`) its species', anyone else
 *  the map's person pool. */
export function unitHitpoints(content: ContentSet, species: number | undefined): number {
  return (
    (species === undefined ? undefined : contentIndex(content).species.get(species)?.hitpoints) ??
    personHitpoints(content)
  );
}

/** Authored rule: preserve the health fraction when a pool changes size, rounding down with a living
 *  minimum of one HP. */
export function resizeUnitHealth(world: World, e: Entity, previous: number, next: number): void {
  const health = world.tryGet(e, Health);
  if (previous === next || health === undefined) return;
  const changed = world.mut(e, Health);
  changed.hitpoints =
    health.hitpoints <= 0 ? 0 : Math.max(1, Math.floor((health.hitpoints * next) / health.max));
  changed.max = next;
}
