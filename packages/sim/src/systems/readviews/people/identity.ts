import { type ContentSet, isArmedClass } from '@open-northland/data';
import { Settler, type SettlerIdentity, type SettlerView } from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { foldSettler } from './fold.js';

/**
 * The pair `e`'s content lookups key by: its tribe and the job it is played as in `content` (`foldSettler`).
 * A soldier is played as the class the good in his weapon slot arms; a civilian as the job of his stage and
 * sex, a hero as his hero's and a monster as its species'; anyone else as the job he stores, read as his own
 * component without allocating. A class, a staged, a hero's or a species' identity is shared per content,
 * so the read allocates nothing either.
 */
export function settlerIdentity(world: World, content: ContentSet, e: Entity): SettlerIdentity {
  return identityOf(world, content, e, world.get(e, Settler));
}

/** {@link settlerIdentity} of `e`, or undefined when `e` holds no {@link Settler}. */
export function trySettlerIdentity(
  world: World,
  content: ContentSet,
  e: Entity,
): SettlerIdentity | undefined {
  const settler = world.tryGet(e, Settler);
  return settler === undefined ? undefined : identityOf(world, content, e, settler);
}

/** The job `e` is played as, or null for a settler without one. */
export function playedJobOf(world: World, content: ContentSet, e: Entity): number | null {
  return settlerIdentity(world, content, e).jobType;
}

/**
 * The identity of a job the caller names rather than a settler's own: a vehicle's crew, the civilian a
 * fallback clip is looked up as, a job a script or a table lists. Allocates; a hot caller keeps it.
 */
export function playedIdentity(tribe: number, jobType: number | null): SettlerIdentity {
  return { tribe, jobType } as SettlerIdentity;
}

/** The armed class `e` is played as, which a class's post and a count of the class match; undefined for
 *  anyone not played as one. */
export function playedClass(world: World, content: ContentSet, e: Entity): number | undefined {
  const job = trySettlerIdentity(world, content, e)?.jobType ?? null;
  return job !== null && isArmedClass(content, job) ? job : undefined;
}

function identityOf(world: World, content: ContentSet, e: Entity, settler: SettlerView): SettlerIdentity {
  const played = foldSettler(world, content, e, settler, true);
  return played === settler.jobType
    ? (settler as SettlerIdentity)
    : classIdentity(memoOf(content), settler.tribe, played);
}

/**
 * Per content, the identities a settler is played as when it is not its own component, each by
 * {@link identityKey}: a class's, a staged one's, a hero's and a species' identity is shared, so a read
 * allocates nothing once that identity was met.
 */
const memos = new WeakMap<ContentSet, Map<number, SettlerIdentity>>();
/** The content asked last and its memo, so one world's reads skip the weak-map lookup. The strong
 *  references keep that content alive until another is asked. */
let lastContent: ContentSet | undefined;
let lastMemo: Map<number, SettlerIdentity> | undefined;

function memoOf(content: ContentSet): Map<number, SettlerIdentity> {
  if (content === lastContent && lastMemo !== undefined) return lastMemo;
  let memo = memos.get(content);
  if (memo === undefined) {
    memo = new Map();
    memos.set(content, memo);
  }
  lastContent = content;
  lastMemo = memo;
  return memo;
}

/** The job ids an {@link identityKey} spans per tribe, the null job included. */
const IDENTITY_JOB_SPAN = 2 ** 16;
/** The tribes an {@link identityKey} spans, so the key stays a safe integer. */
const IDENTITY_TRIBE_SPAN = 2 ** 16;

/** The flat memo key of a tribe and a played job, or -1 when a field falls outside its span. */
function identityKey(tribe: number, jobType: number | null): number {
  const job = jobType === null ? 0 : jobType + 1;
  if (
    !Number.isInteger(tribe) ||
    !Number.isInteger(job) ||
    tribe < 0 ||
    tribe >= IDENTITY_TRIBE_SPAN ||
    job < 0 ||
    job >= IDENTITY_JOB_SPAN
  )
    return -1;
  return tribe * IDENTITY_JOB_SPAN + job;
}

function classIdentity(
  memo: Map<number, SettlerIdentity>,
  tribe: number,
  jobType: number | null,
): SettlerIdentity {
  const key = identityKey(tribe, jobType);
  if (key < 0) return playedIdentity(tribe, jobType);
  let identity = memo.get(key);
  if (identity === undefined) {
    identity = playedIdentity(tribe, jobType);
    memo.set(key, identity);
  }
  return identity;
}
