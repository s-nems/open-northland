import type { ContentSet } from '@open-northland/data';
import type { SettlerIdentity } from '../../../components/index.js';

/**
 * The identity of a job the caller names rather than a settler's own: a vehicle's crew, the civilian a
 * fallback clip is looked up as, a job a script or a table lists. Allocates; a hot caller keeps it.
 */
export function playedIdentity(tribe: number, jobType: number | null): SettlerIdentity {
  return { tribe, jobType } as SettlerIdentity;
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

/** The shared identity of `tribe` played as `jobType` in `content`. */
export function classIdentity(content: ContentSet, tribe: number, jobType: number | null): SettlerIdentity {
  const key = identityKey(tribe, jobType);
  if (key < 0) return playedIdentity(tribe, jobType);
  const memo = memoOf(content);
  let identity = memo.get(key);
  if (identity === undefined) {
    identity = playedIdentity(tribe, jobType);
    memo.set(key, identity);
  }
  return identity;
}
