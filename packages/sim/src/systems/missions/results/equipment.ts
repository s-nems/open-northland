import { type EquipCategory, MISSION_BEHAVIOUR } from '@open-northland/data';
import {
  Equipment,
  ensureEquipment,
  Health,
  hasMissionBehaviour,
  writeEquipSlot,
} from '../../../components/index.js';
import { contentIndex } from '../../../core/content-index.js';
import { ZERO } from '../../../core/fixed.js';
import type { Entity, World } from '../../../ecs/world.js';
import { towerPostFor } from '../../conflict/tower-post.js';
import type { ContentContext, SystemContext } from '../../context.js';
import {
  canEquipCategory,
  heroMayCarry,
  isHero,
  mayChangeEquipSlot,
  trySettlerIdentity,
} from '../../readviews/index.js';
import { wieldWeaponGoodInPlace } from '../../settlers/atomics/effects/goods/weapon-class.js';
import { chanceHolds } from '../goals/counters.js';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';
import { missionHumans } from '../targets.js';

/** The slot a weapon swap writes, which a hero's class keeps fixed. */
const WEAPON_SLOT: EquipCategory = 'weapon';

/** The first misc place of a person who wears nothing yet. */
const FIRST_MISC_PLACE = 0;

/**
 * Our line, not the original's: give every living member of group `humanId` a fresh `good` in the slot
 * its equip class names, by the rules a person takes goods by. The good in a slot goes, as a gear step
 * replaces it; a carried good takes the first free place and is lost on a person with none. A weapon is
 * taken up as at a store, so a soldier's class follows it, but he keeps his stance and post. A member who
 * may not hold the good, a woman, a child or a hero outside his bag, is left as he is, and so is one the
 * map marks with the hero glow, who keeps what he was placed with. A good no slot
 * takes acts on nobody. With `sharePct` each member who could take the good draws once, in member order,
 * whether he gets it; without it nobody draws.
 */
export function equipScriptedHumans(
  pass: MissionPass,
  index: number,
  op: Extract<MissionResultOp, { opcode: 'EquipHumans' }>,
): void {
  const { world, ctx } = pass;
  const { good, sharePct } = op;
  const category = contentIndex(ctx.content).goods.get(good)?.equip?.category;
  if (category === undefined) {
    pass.reportFailed(index, op.opcode);
    return;
  }
  for (const e of missionHumans(world, op.humanId)) {
    if (!isLiving(world, e) || !mayTake(world, ctx, e, good, category)) continue;
    const place =
      category === 'misc' ? (world.tryGet(e, Equipment)?.misc.indexOf(null) ?? FIRST_MISC_PLACE) : 0;
    if (place < 0) continue;
    if (sharePct !== undefined && !chanceHolds(ctx.rng, sharePct)) continue;
    ensureEquipment(world, e);
    if (category === 'weapon') wieldWeaponGoodInPlace(world, ctx, e, good);
    else writeEquipSlot(world, e, category, place, { goodType: good, degreeOfUse: ZERO });
  }
}

/**
 * Our line: every living member of group `humanId` whose weapon is `weapon` takes up a fresh `newWeapon`
 * ({@link replaceWeapon}), but for one with the hero glow. A good that is no weapon reports the line failed.
 */
export function replaceScriptedWeapon(
  pass: MissionPass,
  index: number,
  op: Extract<MissionResultOp, { opcode: 'ReplaceHumansWeapon' }>,
): void {
  const { world, ctx } = pass;
  const goods = contentIndex(ctx.content).goods;
  const isWeapon = (good: number) => goods.get(good)?.equip?.category === 'weapon';
  if (!isWeapon(op.weapon) || !isWeapon(op.newWeapon)) {
    pass.reportFailed(index, op.opcode);
    return;
  }
  for (const e of missionHumans(world, op.humanId))
    if (isLiving(world, e) && !glows(world, e) && mayChangeEquipSlot(world, e, WEAPON_SLOT))
      replaceWeapon(world, ctx, e, op.weapon, op.newWeapon);
}

/**
 * Swap `e`'s weapon `from` for a fresh `to`, taken up as at a store, so his class and combat weapon
 * follow it, while he keeps his stance and its anchor; the old weapon is gone. A man posted to a tower
 * keeps his weapon: each of its posts takes one bow class, so another class would take him off it.
 */
function replaceWeapon(world: World, ctx: SystemContext, e: Entity, from: number, to: number): void {
  if (world.tryGet(e, Equipment)?.weapon?.goodType !== from || towerPostFor(world, ctx, e) !== null) return;
  wieldWeaponGoodInPlace(world, ctx, e, to);
}

/** A person whose life pool is not drained: one the reaper has yet to take holds nothing new. */
function isLiving(world: World, e: Entity): boolean {
  return (world.tryGet(e, Health)?.hitpoints ?? 0) > 0;
}

/** A person the map marks with the hero glow, as a map's chosen champion. */
function glows(world: World, e: Entity): boolean {
  return hasMissionBehaviour(world, e, MISSION_BEHAVIOUR.GLOWS);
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
  if (settler === undefined || glows(world, e)) return false;
  if (!mayChangeEquipSlot(world, e, category)) return false;
  return isHero(world, e)
    ? heroMayCarry(ctx.content, good)
    : canEquipCategory(ctx.content, settler.jobType, category);
}
