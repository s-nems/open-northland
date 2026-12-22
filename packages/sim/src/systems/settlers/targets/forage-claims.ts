import { ForageClaim } from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { EntityReferences } from '../../spatial/entity-references.js';

const claimedByWorld = new WeakMap<World, EntityReferences<{ bush: Entity }>>();

/** Whether a forager is walking to pick `bush`. */
export function bushClaimed(world: World, bush: Entity): boolean {
  let claims = claimedByWorld.get(world);
  if (claims === undefined) {
    const created = new EntityReferences(world, ForageClaim, (value) => value.bush);
    world.registerCacheVerifier('forageClaims', () => created.verify());
    claimedByWorld.set(world, created);
    claims = created;
  }
  return claims.at(bush).length > 0;
}

/** Claim `bush` for `forager`'s walk to it, in place of any bush it claimed before. */
export function claimBush(world: World, forager: Entity, bush: Entity): void {
  world.add(forager, ForageClaim, { bush });
}

/** Release `forager`'s bush claim, if it holds one. */
export function releaseBushClaim(world: World, forager: Entity): void {
  world.remove(forager, ForageClaim);
}
