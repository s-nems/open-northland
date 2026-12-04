import type { MapSiege } from '@open-northland/data';
import { Settler } from '../../components/index.js';
import { contentIndex } from '../../core/content-index.js';
import type { World } from '../../ecs/world.js';
import { garrisonSlots, postIndexOf, siegePostIndex } from '../ai-shared/military/defence/posts.js';
import { anchorNodeOf } from '../ai-shared/node-geometry.js';
import { isBuilt, ownedBuildings } from '../ai-shared/seat-roster.js';
import type { SystemContext } from '../context.js';
import { classWeaponGood } from '../readviews/index.js';
import { assignedWorkers } from '../stores/assigned-workers.js';
import { spawnPostedAtKeep } from './keep.js';

type TowerGarrison = NonNullable<MapSiege['towerGarrison']>;

/**
 * Make each finished stronghold tower's missing archers at the keep, posted to it, so they walk up and man
 * it. A tower raised again since is one of the seat's buildings like the first, so it is manned again.
 */
export function keepTowerGarrison(
  world: World,
  ctx: SystemContext,
  siege: MapSiege,
  garrison: TowerGarrison,
): void {
  const seat = siege.stronghold.seat;
  const index = contentIndex(ctx.content);
  for (const tower of ownedBuildings(world, seat)) {
    const posts = garrisonSlots(world, ctx, tower);
    if (posts.size === 0 || !isBuilt(world, tower)) continue;
    const anchor = anchorNodeOf(world, tower);
    if (anchor === null) continue;
    const held = new Map<number, number>();
    for (const e of assignedWorkers(world, tower)) {
      const jobType = world.tryGet(e, Settler)?.jobType ?? null;
      const post = postIndexOf(world, ctx, tower, jobType, classWeaponGood(world, ctx.content, e));
      if (post !== undefined) held.set(post, (held.get(post) ?? 0) + 1);
    }
    for (const slot of garrison.slots) {
      const post = siegePostIndex(world, ctx, tower, slot);
      const jobType = index.jobTypeBySlug.get(slot.job);
      if (post === undefined || jobType === undefined) continue;
      const weaponGood = slot.weapon === undefined ? undefined : index.goodTypeBySlug.get(slot.weapon);
      const man = weaponGood === undefined ? { jobType } : { jobType, weaponGood };
      const missing = Math.min(slot.count, posts.get(post) ?? 0) - (held.get(post) ?? 0);
      for (let i = 0; i < missing; i++) {
        // A tower that would not take one takes no more this beat; the next beat tries again.
        if (spawnPostedAtKeep(world, ctx, siege, man, tower, anchor) === null) break;
      }
    }
  }
}
