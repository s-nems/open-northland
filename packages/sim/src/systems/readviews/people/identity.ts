import {
  armedClassOf,
  armedJob,
  type ContentSet,
  foldsHero,
  foldsPerson,
  takesArms,
} from '@open-northland/data';
import { Equipment, Settler, type SettlerIdentity, type SettlerView } from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { personJobOfSettler } from './stage.js';

/**
 * The pair `e`'s content lookups key by: its tribe and the job it is played as in `content`. A soldier is
 * played as the class the good in his weapon slot arms; a civilian as the job of his stage and sex, a hero
 * as his hero's and a monster as its species' (`personJobOf`); anyone else as the job he stores, read as
 * his own component without allocating. A class, a staged, a hero's or a species' identity is shared per
 * content, so the read allocates nothing either.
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

/** The weapon good of the armed class `e` is played as, which a class's post and a count of the class
 *  match; undefined for anyone not played as an armed class. */
export function classWeaponGood(world: World, content: ContentSet, e: Entity): number | undefined {
  const identity = trySettlerIdentity(world, content, e);
  return identity === undefined || identity.jobType === null
    ? undefined
    : armedClassOf(content, identity.tribe, identity.jobType)?.weaponGood;
}

function identityOf(world: World, content: ContentSet, e: Entity, settler: SettlerView): SettlerIdentity {
  const job = settler.jobType;
  if (job === null) {
    const played = personJobOfSettler(world, content, e, settler);
    return played === null
      ? (settler as SettlerIdentity)
      : classIdentity(memoOf(content), settler.tribe, played);
  }
  if (foldsPerson(content, job) || foldsHero(content, job)) {
    const person = personJobOfSettler(world, content, e, settler);
    return person === job
      ? (settler as SettlerIdentity)
      : classIdentity(memoOf(content), settler.tribe, person);
  }
  if (!takesArms(content, job)) return settler as SettlerIdentity;
  const good = world.tryGet(e, Equipment)?.weapon?.goodType;
  return good === undefined
    ? (settler as SettlerIdentity)
    : armedIdentity(content, memoOf(content), settler, job, good);
}

/**
 * Per content, the identities a settler is played as when it is not its own component: each class or
 * staged identity by {@link identityKey} (a staged one keyed by the tribe and the job its profession,
 * stage and sex fold into), and the one the good in a soldier's weapon slot plays him as by
 * {@link armedKey} (null where it arms no class of his profession). A soldier's read is one lookup and
 * allocates nothing once his weapon was met.
 */
interface IdentityMemo {
  readonly classes: Map<number, SettlerIdentity>;
  readonly armed: Map<number, SettlerIdentity | null>;
}

const memos = new WeakMap<ContentSet, IdentityMemo>();
/** The content asked last and its memo, so one world's reads skip the weak-map lookup. The strong
 *  references keep that content alive until another is asked. */
let lastContent: ContentSet | undefined;
let lastMemo: IdentityMemo | undefined;

function memoOf(content: ContentSet): IdentityMemo {
  if (content === lastContent && lastMemo !== undefined) return lastMemo;
  let memo = memos.get(content);
  if (memo === undefined) {
    memo = { classes: new Map(), armed: new Map() };
    memos.set(content, memo);
  }
  lastContent = content;
  lastMemo = memo;
  return memo;
}

/** The job ids an {@link identityKey} spans per tribe, the null job included. */
const IDENTITY_JOB_SPAN = 2 ** 16;

function identityKey(tribe: number, jobType: number | null): number {
  return tribe * IDENTITY_JOB_SPAN + (jobType === null ? 0 : jobType + 1);
}

/** Exclusive bounds of an {@link armedKey}'s fields; a soldier outside them is read unmemoized. */
const ARMED_KEY_JOB_SPAN = 2 ** 10;
const ARMED_KEY_TRIBE_SPAN = 2 ** 8;
const ARMED_KEY_WEAPON_SPAN = 2 ** 16;

/** The flat memo key of a soldier's weapon read, or -1 when a field falls outside its span. */
function armedKey(tribe: number, job: number, weapon: number): number {
  if (
    !Number.isInteger(tribe) ||
    !Number.isInteger(job) ||
    !Number.isInteger(weapon) ||
    tribe < 0 ||
    tribe >= ARMED_KEY_TRIBE_SPAN ||
    job < 0 ||
    job >= ARMED_KEY_JOB_SPAN ||
    weapon < 0 ||
    weapon >= ARMED_KEY_WEAPON_SPAN
  )
    return -1;
  return (weapon * ARMED_KEY_TRIBE_SPAN + tribe) * ARMED_KEY_JOB_SPAN + job;
}

/** The identity `settler` of profession `job` is played as by the good `good` in his weapon slot. */
function armedIdentity(
  content: ContentSet,
  memo: IdentityMemo,
  settler: SettlerView,
  job: number,
  good: number,
): SettlerIdentity {
  const key = armedKey(settler.tribe, job, good);
  let held = key < 0 ? undefined : memo.armed.get(key);
  if (held === undefined) {
    const played = armedJob(content, settler.tribe, job, good);
    held = played === undefined ? null : classIdentity(memo, settler.tribe, played);
    if (key >= 0) memo.armed.set(key, held);
  }
  return held ?? (settler as SettlerIdentity);
}

function classIdentity(memo: IdentityMemo, tribe: number, jobType: number | null): SettlerIdentity {
  const key = identityKey(tribe, jobType);
  let identity = memo.classes.get(key);
  if (identity === undefined) {
    identity = playedIdentity(tribe, jobType);
    memo.classes.set(key, identity);
  }
  return identity;
}
