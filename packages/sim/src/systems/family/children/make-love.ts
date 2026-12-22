import { personJob } from '@open-northland/data';
import {
  AssistantChildOrder,
  ChildOrder,
  consumeAssistantCounter,
  MakingLove,
  Marriage,
  ownerOf,
  recordLedgerCount,
} from '../../../components/index.js';
import { CIVILIST_JOB } from '../../../core/content-index/jobs.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { SystemContext } from '../../context.js';
import { atomicDurationForName, boundAtomicAnimation } from '../../readviews/animations.js';
import { playedIdentity } from '../../readviews/index.js';
import { stepOut } from '../../settlers/indoors.js';
import { spawnNewborn } from '../../spawn/index.js';

/** The make-love atomic id (`logicdefines.inc` `MAKE_LOVE = 78`), used to resolve the hearts phase's
 *  duration from the tribe's bound animation. */
const MAKE_LOVE_ATOMIC_ID = 78;

/** Hearts-phase length (ticks) when no make_love animation resolves from content: the viking
 *  `viking_civilist_make_love` `length 200` (`atomicanimations.ini`), pinned as the fallback. */
const MAKE_LOVE_DURATION_FALLBACK = 200;

/** The wife and the husband, by sex, whose make_love clips {@link makeLoveDuration} reads. */
const COUPLE_SEXES = [true, false] as const;

/** How long the couple makes love: the longer of the make_love clips the tribe binds to a grown woman's
 *  and a grown man's civilian job, or the pinned fallback when neither resolves. */
export function makeLoveDuration(ctx: SystemContext, tribe: number): number {
  const durations = COUPLE_SEXES.map((female) => personJob(ctx.content, CIVILIST_JOB, undefined, female))
    .map((jobType) => boundAtomicAnimation(ctx.content, playedIdentity(tribe, jobType), MAKE_LOVE_ATOMIC_ID))
    .filter((name): name is string => name !== undefined)
    .map((name) => atomicDurationForName(ctx.content, name));
  return durations.length > 0 ? Math.max(...durations) : MAKE_LOVE_DURATION_FALLBACK;
}

/** The birth: the newborn joins the family, linked to both parents, and the family steps back outside.
 *  Emits `settlerBorn` (the original's `DM_MUSIC_TYPE_JINGLE_BIRTH` moment). Named approximation: the
 *  give_birth atomic (`logicdefines.inc` 80) is never played, because no birth animation is bound. */
export function birth(
  world: World,
  ctx: SystemContext,
  mother: Entity,
  father: Entity,
  home: Entity,
  sex: 'female' | 'male',
): void {
  const baby = spawnNewborn(world, ctx.content, mother, home, sex, ctx.names, ctx.tick);
  world.mut(mother, Marriage).child = baby;
  world.mut(father, Marriage).child = baby;
  // A counter-funded order pays its assistant counter the moment the child exists.
  if (world.has(mother, AssistantChildOrder)) {
    consumeAssistantCounter(world, ownerOf(world, mother), sex === 'female' ? 'extraWomen' : 'extraMen');
    world.remove(mother, AssistantChildOrder);
  }
  world.remove(mother, ChildOrder);
  world.remove(home, MakingLove);
  stepOut(world, mother);
  stepOut(world, father);
  recordLedgerCount(world, ownerOf(world, baby), 'settlersBorn');
  ctx.events.emit({ kind: 'settlerBorn', entity: baby });
}
