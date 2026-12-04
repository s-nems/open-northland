import type { AtomicAnimation } from '@open-northland/data';
import { needsEnabled, type SettlerIdentity } from '../../../../components/index.js';
import type { AtomicEffect } from '../../../../core/atomic-effect.js';
import type { Entity, World } from '../../../../ecs/world.js';
import type { SystemContext } from '../../../context.js';
import { applyNeedUnits, mutNeeds, settlerCarriesNeeds } from '../../../lifecycle/needs/index.js';
import { atomicClip, clipEventFactsOf, clipFrameAt } from '../../../readviews/animations.js';
import { ATOMIC_EVENT_CHANNEL, jobIgnoresHomeHouse, trySettlerIdentity } from '../../../readviews/index.js';
import { isAtOwnHome } from '../../indoors.js';

// The need half of an atomic: the extracted `atomicanimations.ini` `event <at> <channel> <delta>` tuples,
// applied at the frame each names. Work drains, meals, rest and prayer all reach a settler's bars through
// here, so a clip's own data decides what an action is worth and an interrupted clip keeps the pulses it
// already played.

/** How much more a food event counts at home. */
export const AT_HOME_FACTOR = 2;
/** How much a rest event counts away from home, for a trade that goes home at all. */
export const AWAY_REST_DIVISOR = 2;

/**
 * Apply the need events the clip `e` is playing carries at its current frame, for a settler whose bars move
 * at all ({@link settlerCarriesNeeds}). Original behavior, for either sign of an event:
 * - rest counts in full at home ({@link isAtOwnHome}) and half away from it, unless the trade is one
 *   `jobtypes.ini` marks `ignoresHomeHouseFlag`;
 * - food counts double at home;
 * - company and piety count as authored.
 */
export function applyAtomicNeedEvents(
  world: World,
  ctx: SystemContext,
  e: Entity,
  atomic: { readonly atomicId: number; readonly effect: AtomicEffect },
  clipTick: number,
  repeatClip = true,
): void {
  if (!needsEnabled(world)) return;
  const settler = trySettlerIdentity(world, ctx.content, e);
  if (settler === undefined) return;
  applyClipNeedEvents(
    world,
    ctx,
    e,
    settler,
    atomicClip(ctx.content, settler, atomic.atomicId),
    clipTick,
    repeatClip,
  );
}

/** {@link applyAtomicNeedEvents} for a pass that has checked needs are on and resolved the settler's clip. */
export function applyClipNeedEvents(
  world: World,
  ctx: SystemContext,
  e: Entity,
  settler: SettlerIdentity,
  animation: AtomicAnimation | undefined,
  clipTick: number,
  repeatClip = true,
): void {
  if (animation === undefined) return;
  // A workshop batch never wraps: a replacement maker may bind a shorter clip.
  const frame = repeatClip ? clipFrameAt(clipTick, animation.length) : clipTick - 1;
  if (!clipEventFactsOf(animation).needFrames.has(frame)) return;
  if (!settlerCarriesNeeds(world, ctx.content, e, settler)) return;

  let rest = 0;
  let food = 0;
  let company = 0;
  let piety = 0;
  let atHome: boolean | undefined;
  for (let i = 0; i < animation.events.length; i++) {
    const event = animation.events[i];
    if (event === undefined) continue;
    if (event.at !== frame) continue;
    const delta = event.value ?? 0;
    if (delta === 0) continue;
    if (event.type === ATOMIC_EVENT_CHANNEL.REST) {
      atHome ??= isAtOwnHome(world, ctx, e);
      rest +=
        atHome || jobIgnoresHomeHouse(ctx.content, settler.jobType)
          ? delta
          : Math.trunc(delta / AWAY_REST_DIVISOR);
    } else if (event.type === ATOMIC_EVENT_CHANNEL.HUNGER) {
      atHome ??= isAtOwnHome(world, ctx, e);
      food += atHome ? delta * AT_HOME_FACTOR : delta;
    } else if (event.type === ATOMIC_EVENT_CHANNEL.LEISURE) company += delta;
    else if (event.type === ATOMIC_EVENT_CHANNEL.PIETY) piety += delta;
  }
  if (rest === 0 && food === 0 && company === 0 && piety === 0) return;

  const s = mutNeeds(world, e, ctx.tick);
  if (rest !== 0) s.fatigue = applyNeedUnits(s.fatigue, rest);
  if (food !== 0) s.hunger = applyNeedUnits(s.hunger, food);
  if (company !== 0) s.enjoyment = applyNeedUnits(s.enjoyment, company);
  if (piety !== 0) s.piety = applyNeedUnits(s.piety, piety);
}
