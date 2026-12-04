import type { EquipCategory } from '@open-northland/data';
import { Equipment, ensureEquipment, Health, writeEquipSlot } from '../../../components/index.js';
import { contentIndex } from '../../../core/content-index.js';
import { ZERO } from '../../../core/fixed.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { ContentContext } from '../../context.js';
import {
  canEquipCategory,
  heroMayCarry,
  isHero,
  mayChangeEquipSlot,
  trySettlerIdentity,
} from '../../readviews/index.js';
import { wieldWeaponGoodInPlace } from '../../settlers/atomics/effects/goods/weapon-class.js';
import type { MissionPass } from '../pass.js';
import { missionHumans } from '../targets.js';

/**
 * Our line, not the original's: give every living member of group `humanId` a fresh `good` in the slot
 * its equip class names, by the rules a person takes goods by. The good in a slot goes, as a gear step
 * replaces it; a carried good takes the first free place and is lost on a person with none. A weapon is
 * taken up as at a store, so a soldier's class follows it, but he keeps his stance and post. A member who
 * may not hold the good, a woman, a child or a hero outside his bag, is left as he is. A good no slot
 * takes acts on nobody.
 */
export function equipScriptedHumans(pass: MissionPass, index: number, humanId: number, good: number): void {
  const { world, ctx } = pass;
  const category = contentIndex(ctx.content).goods.get(good)?.equip?.category;
  if (category === undefined) {
    pass.reportFailed(index, 'EquipHumans');
    return;
  }
  for (const e of missionHumans(world, humanId)) {
    if (!isLiving(world, e) || !mayTake(world, ctx, e, good, category)) continue;
    ensureEquipment(world, e);
    const place = category === 'misc' ? world.get(e, Equipment).misc.indexOf(null) : 0;
    if (place < 0) continue;
    if (category === 'weapon') wieldWeaponGoodInPlace(world, ctx, e, good);
    else writeEquipSlot(world, e, category, place, { goodType: good, degreeOfUse: ZERO });
  }
}

/** A person whose life pool is not drained: one the reaper has yet to take holds nothing new. */
function isLiving(world: World, e: Entity): boolean {
  return (world.tryGet(e, Health)?.hitpoints ?? 0) > 0;
}

/** Whether `e` may take `good` into its `category` slot: a grown man who is no hero what his trade may
 *  wear, a hero what he may carry. */
function mayTake(
  world: World,
  ctx: ContentContext,
  e: Entity,
  good: number,
  category: EquipCategory,
): boolean {
  const settler = trySettlerIdentity(world, ctx.content, e);
  if (settler === undefined) return false;
  if (!mayChangeEquipSlot(world, ctx.content, e, category)) return false;
  return isHero(world, ctx.content, e)
    ? heroMayCarry(ctx.content, good)
    : canEquipCategory(ctx.content, settler.jobType, category);
}
