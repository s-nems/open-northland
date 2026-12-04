import { Crop, type CurrentAtomicState, HarvestFocus, Position } from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { nodeOfPosition } from '../../../nav/halfcell.js';
import type { SystemContext } from '../../context.js';
import { atomicDuration, isTransformAtomic } from '../../readviews/animations.js';
import { settlerIdentity, trySettlerIdentity } from '../../readviews/index.js';
import { IDLE_SHORT_ATOMIC_IDS } from './start.js';

// What follows a counted stroke that leaves its node standing. Original behavior: a collector keeps its
// target across strokes, so after a transform stroke on a standing node (tree) the same clip plays once
// more and lands nothing, one of the three short idle clips follows, and the gatherer then picks its
// target and stance afresh; a split-up stroke (stone, clay, ore) starts the next clip at once from the
// same stance, and it counts. A field's reap stroke (wheat, herb) ends the farmer's task instead: the
// field loop picks the field again and walks in from a fresh stance, and that next stroke counts.

/** How a gatherer takes its node up again after a counted stroke that left it standing. */
export type StrokeTakeUp = 'followThrough' | 'inPlace' | 'fresh';

export function strokeTakeUp(
  world: World,
  ctx: SystemContext,
  settler: Entity,
  node: Entity,
  atomicId: number,
): StrokeTakeUp {
  if (world.has(node, Crop)) return 'fresh';
  const identity = trySettlerIdentity(world, ctx.content, settler);
  return identity !== undefined && isTransformAtomic(ctx.content, identity, atomicId)
    ? 'followThrough'
    : 'inPlace';
}

/** Remember the part-worked node on the settler, dropping any stance, so its next plan returns to the
 *  node from a fresh stance. */
export function rememberHarvestNode(world: World, settler: Entity, node: Entity): void {
  world.add(settler, HarvestFocus, { node });
}

/** Remember the part-worked node together with the stance the stroke was struck from, so the next plan
 *  takes the node up again without moving. */
export function holdHarvestStance(world: World, ctx: SystemContext, settler: Entity, node: Entity): void {
  const terrain = ctx.terrain;
  const position = world.tryGet(settler, Position);
  if (terrain === undefined || position === undefined) {
    world.add(settler, HarvestFocus, { node });
    return;
  }
  const { hx, hy } = nodeOfPosition(position.x, position.y);
  world.add(settler, HarvestFocus, { node, stance: terrain.nodeAtClamped(hx, hy) });
}

/** Re-arm the just-completed counted stroke as its follow-through: the same clip, no effect. */
export function armStrokeFollowThrough(atomic: CurrentAtomicState, node: Entity): void {
  atomic.effect = { kind: 'harvestFollowThrough', resource: node };
}

/** Re-arm the just-completed follow-through as the stroke's rest: a short idle slot drawn from the
 *  sim's stream, timed by the settler's own clip for it. */
export function armStrokeRest(
  world: World,
  ctx: SystemContext,
  settler: Entity,
  atomic: CurrentAtomicState,
): void {
  const identity = settlerIdentity(world, ctx.content, settler);
  const atomicId = IDLE_SHORT_ATOMIC_IDS[ctx.rng.int(IDLE_SHORT_ATOMIC_IDS.length)];
  if (atomicId === undefined) throw new Error('the stroke rest slots are never empty');
  atomic.atomicId = atomicId;
  atomic.duration = atomicDuration(ctx.content, identity, atomicId);
  atomic.clipTicks = undefined;
  atomic.effect = { kind: 'idle' };
  atomic.targetEntity = null;
}
