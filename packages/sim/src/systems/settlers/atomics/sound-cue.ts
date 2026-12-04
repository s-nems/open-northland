import type { AtomicAnimation } from '@open-northland/data';
import { isWildlife } from '../../../components/index.js';
import type { AtomicEffect } from '../../../core/atomic-effect.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { ContentContext, SystemContext } from '../../context.js';
import {
  atomicAnimationByName,
  atomicClip,
  boundAnimalAtomicAnimation,
  type ClipSpan,
  clipEventFactsOf,
} from '../../readviews/animations.js';
import { settlerIdentity, trySettlerIdentity } from '../../readviews/index.js';

/** The running atomic a cue lookup reads: its join key, its two clocks, and its effect. */
export interface SoundingAtomic extends ClipSpan {
  readonly atomicId: number;
  readonly effect?: { readonly kind: AtomicEffect['kind'] };
}

/**
 * The clip whose sounds `settler` plays for this atomic, or `undefined` when nothing placeable resolves.
 *
 * Wildlife resolves its own tribe's binding only: the civilian fallback belongs to the human bodies, and a
 * bear must not punch like a civilian. The cue frames index the clip's own clock, so an atomic spanning
 * fewer clip ticks than the clip is playing something else - a settler asleep in the `_home` twin of its
 * bound sleep clip - and can place none of them.
 */
function soundingClip(
  world: World,
  ctx: SystemContext,
  settler: Entity,
  atomic: SoundingAtomic,
): AtomicAnimation | undefined {
  const s = trySettlerIdentity(world, ctx.content, settler);
  if (s === undefined) return undefined;
  return soundingClipOf(world, ctx, settler, atomic, atomicClip(ctx.content, s, atomic.atomicId));
}

/** {@link soundingClip} for a settler whose {@link atomicClip} is already resolved as `clip`. */
export function soundingClipOf(
  world: World,
  ctx: ContentContext,
  settler: Entity,
  atomic: SoundingAtomic,
  clip: AtomicAnimation | undefined,
): AtomicAnimation | undefined {
  let anim = clip;
  if (isWildlife(world, settler)) {
    const s = settlerIdentity(world, ctx.content, settler);
    const name = boundAnimalAtomicAnimation(ctx.content, s, atomic.atomicId);
    anim = name === undefined ? undefined : atomicAnimationByName(ctx.content, name);
  }
  if (anim === undefined) return undefined;
  return (atomic.clipTicks ?? atomic.duration) < anim.length ? undefined : anim;
}

/** Whether this atomic's clip sounds itself, so no engine-chosen sound is wanted for it. */
export function atomicClipSounds(
  world: World,
  ctx: SystemContext,
  settler: Entity,
  atomic: SoundingAtomic,
): boolean {
  const anim = soundingClip(world, ctx, settler, atomic);
  return anim !== undefined && clipEventFactsOf(anim).soundCues.length > 0;
}

/**
 * Emit the sound cues a settler's running atomic authors on this tick: every `event <at> 34 <id>` row of
 * its clip landing on the clip ticks past `before` through `played` (`eventTick`), carrying `<id>` as the
 * sound bank's `logicSoundType`. A clip authoring no such row is silent. `clip` is the settler's resolved
 * {@link atomicClip}.
 */
export function emitAtomicSoundCues(
  world: World,
  ctx: SystemContext,
  settler: Entity,
  atomic: SoundingAtomic,
  before: number,
  played: number,
  clip: AtomicAnimation | undefined,
): void {
  if (played === before) return;
  const anim = soundingClipOf(world, ctx, settler, atomic, clip);
  if (anim === undefined) return;
  const sip = atomic.effect?.kind === 'drink';
  for (const cue of clipEventFactsOf(anim).soundCues) {
    if (cue.tick > before && cue.tick <= played)
      ctx.events.emit({
        kind: 'atomicSound',
        entity: settler,
        soundType: cue.soundType,
        ...(sip ? { sip: true as const } : {}),
      });
  }
}
