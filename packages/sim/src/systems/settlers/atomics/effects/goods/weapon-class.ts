import {
  AssistantRecruit,
  type AssistantRecruitIntent,
  consumeAssistantCounter,
  JobAssignment,
  ownerOf,
  Settler,
  Stance,
  setWornWeapon,
  writeEquipSlot,
} from '../../../../../components/index.js';
import { contentIndex } from '../../../../../core/content-index.js';
import { ZERO } from '../../../../../core/fixed.js';
import type { Entity, World } from '../../../../../ecs/world.js';
import type { SystemContext } from '../../../../context.js';
import { applyRearm } from '../../../../economy/jobs/index.js';
import { isSoldier, playedJobOf, WEAPON_MAIN_TYPE } from '../../../../readviews/index.js';

/**
 * A soldier is played as the class of the weapon he wields, read from `weapons.ini` `goodtype` and
 * `jobtype` rather than a hardcoded table; his trade stays the soldier's. The combat `Weapon` travels with
 * the good, so an armed class never exists without its arms. Only a soldier takes a weapon up: a hero keeps
 * his class, and a civilian or scout wearing a weapon good just carries it. Authored: there is no schooling
 * gate between the classes, since the barracks unlocks the profession rather than the weapon.
 */

/** Which weapon class (`maintype`) each arming intent asks for - the assistant's three class rows. */
export const INTENT_WEAPON_CLASS: Readonly<Record<Exclude<AssistantRecruitIntent, 'trainSoldiers'>, number>> =
  {
    trainSword: WEAPON_MAIN_TYPE.SWORD,
    trainSpear: WEAPON_MAIN_TYPE.SPEAR,
    trainBow: WEAPON_MAIN_TYPE.BOW,
  };

/**
 * Put a fresh `goodType` in `e`'s weapon slot and take it up: a soldier wields its weapon row as his combat
 * {@link Weapon}, and one now played as another class drops what his old class held ({@link applyRearm}).
 * Settles the assistant's booking either way - a matching class pays its counter, a player-forced
 * different class releases the booking unpaid so the counter books a fresh recruit.
 */
export function wieldWeaponGood(world: World, ctx: SystemContext, e: Entity, goodType: number): void {
  const before = playedJobOf(world, ctx.content, e);
  writeEquipSlot(world, e, 'weapon', 0, { goodType, degreeOfUse: ZERO });
  if (!isSoldier(world, ctx.content, e)) return;
  const settler = world.get(e, Settler);
  const weapon = contentIndex(ctx.content).weaponByTribeAndGoodType.get(settler.tribe)?.get(goodType);
  if (weapon === undefined || weapon.jobType === undefined) {
    // A display-only weapon (no class row) still settles the booking: the arming pass will never fill the
    // taken slot, so the counter must book someone else instead of waiting forever.
    settleArmingBooking(world, e, undefined);
    return;
  }
  setWornWeapon(world, e, weapon.typeId);
  if (weapon.jobType !== before) rearmed(world, ctx, e);
  settleArmingBooking(world, e, weapon.mainType);
}

/**
 * {@link wieldWeaponGood} for a soldier re-armed where he stands rather than at a store: he keeps the
 * stance and anchor he had, so a guard stays posted in the mode he was given.
 */
export function wieldWeaponGoodInPlace(world: World, ctx: SystemContext, e: Entity, goodType: number): void {
  const stance = world.tryGet(e, Stance);
  const kept = stance === undefined ? undefined : { mode: stance.mode, anchorCell: stance.anchorCell };
  wieldWeaponGood(world, ctx, e, goodType);
  const now = world.tryGet(e, Stance);
  if (kept === undefined || now === undefined) return;
  if (now.mode === kept.mode && now.anchorCell === kept.anchorCell) return;
  const live = world.mut(e, Stance);
  live.mode = kept.mode;
  live.anchorCell = kept.anchorCell;
}

/**
 * Empty `e`'s weapon slot: an armed soldier is played as the bare soldier again and loses the combat
 * {@link Weapon}. Non-soldiers (hero, civilian) keep their class; leaving the band entirely is
 * `applyTradeChange`'s own disarm.
 */
export function unwieldWeapon(world: World, ctx: SystemContext, e: Entity): void {
  const before = playedJobOf(world, ctx.content, e);
  writeEquipSlot(world, e, 'weapon', 0, null);
  if (!isSoldier(world, ctx.content, e)) return;
  setWornWeapon(world, e, null);
  if (before !== playedJobOf(world, ctx.content, e)) rearmed(world, ctx, e);
}

/** `e` is played as another class: the post he held was the old class's, as on any profession change. */
function rearmed(world: World, ctx: SystemContext, e: Entity): void {
  world.remove(e, JobAssignment);
  applyRearm(world, ctx, e);
}

/** Pay (or release) the assistant's arming booking for the weapon class that actually landed -
 *  `mainType` undefined means "not a class weapon at all", which releases like any mismatch. */
function settleArmingBooking(world: World, e: Entity, mainType: number | undefined): void {
  const booking = world.tryMut(e, AssistantRecruit);
  if (booking === undefined || booking.armed || booking.intent === 'trainSoldiers') return;
  if (mainType !== undefined && INTENT_WEAPON_CLASS[booking.intent] === mainType) {
    consumeAssistantCounter(world, ownerOf(world, e), booking.intent);
    booking.armed = true; // the armor leg may still follow
    return;
  }
  world.remove(e, AssistantRecruit);
}
