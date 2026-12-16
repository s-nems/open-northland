import { canonicalJobType } from '@open-northland/content/catalog/ids/index';
import { JOB_TRADER } from '@open-northland/content/catalog/jobs';
import { isSoldierJob } from '@open-northland/content/catalog/professions';
import { isIndoorSettler } from '@open-northland/render/data';
import {
  entityById,
  ONE,
  systems,
  TICKS_PER_SECOND,
  type WorkStatus,
  type WorldSnapshot,
} from '@open-northland/sim';
import { workerRoleOf } from '@open-northland/world/game/sandbox/index';
import {
  type ChildOrderWait,
  childOrderWaitOf,
  healthOf,
  isAdult,
  isInvulnerable,
  isMonster,
  marriageOf,
  needsRuleEnabled,
  num,
  ownerPlayerOf,
  type SnapshotEntity,
  settlerJobType,
  settlerNeedsOf,
  settlersOwnedBy,
  workFlagOf,
  workplaceOf,
} from '@open-northland/world/game/snapshot/index';
import {
  type AssistantReminderSeam,
  AssistantReminders,
  type AssistantSwitchReader,
} from './assistant-reminders.js';
import { idleReasonOf, shortageTradeOf } from './idle-reasons.js';
import { idleNotePending, type MessageNaming, MessageRaiser, type RaisedMessage } from './raise.js';
import { type ShortageReader, type SiteSeam, SiteShortages } from './site-shortages.js';
import { type IdleReason, type PendingMessage, USER_MESSAGE_TYPE } from './types.js';
import { StatusAsks, type WorkAnswer } from './work-asks.js';
import { type StallReader, type WorkshopSeam, WorkshopStalls } from './workshop-stalls.js';

/** Ticks between two sweeps of the snapshot for the conditions no sim event announces; the feed's
 *  duplicate check absorbs the repeats a condition that persists keeps raising. Approximation. */
export const SNAPSHOT_SWEEP_INTERVAL_TICKS = TICKS_PER_SECOND;

/** Sweeps a worker spends without work before the note, about ten seconds idle. Approximation. */
export const IDLE_SWEEPS_BEFORE_MESSAGE = 10;

/** Sweeps a child order's food search must keep missing before its note: one missed search is food
 *  still on its way more often than none in reach, and the search retries each second. Approximation. */
export const NO_FOOD_SWEEPS_BEFORE_MESSAGE = 5;

const NO_MESSAGES: readonly RaisedMessage[] = [];

/** Hunger pinned at the top of the bar is starvation. */
const STARVING_HUNGER: number = ONE;

/** What a settler is doing, as far as the note about having no work is concerned. */
export type Occupation = 'idle' | 'walking' | 'busy';

/** Whether the player dismissed the standing note `pending` repeats. */
export type NoteDismissed = (pending: PendingMessage) => boolean;

export interface SnapshotMessageSource {
  /** The messages due at this snapshot; empty between sweeps. */
  sweep(snapshot: WorldSnapshot, naming: MessageNaming, dismissed?: NoteDismissed): readonly RaisedMessage[];
  /** The seat's stalled workshops as the sweeps judged them; null without the workshop seam. */
  readonly stalls: StallReader | null;
  /** The seat's building sites short of a material as the sweeps judged them; null without the site seam. */
  readonly shortages: ShortageReader | null;
  /** The reason the last sweep held for each idle worker it counted. */
  readonly idleReasons: IdleReasonReader;
  /** The seat's assistant switches as the last sweep read them; null without the assistant seam. */
  readonly assistantSwitches: AssistantSwitchReader | null;
}

/** The reason the last sweep held for an idle worker: null for none the sim named, undefined for a
 *  settler that sweep did not count as idle. */
export type IdleReasonReader = (entity: number) => IdleReason | null | undefined;

type Components = SnapshotEntity['components'];

/** Idle chatter on its way to a partner: the sim starts a pastime chat only from the planner's idle tail,
 *  and its walk lifts the planner's idle marker until the pair stands together. */
function walksToPastimeChat(c: Components): boolean {
  const chat = c.Chat as { kind?: unknown } | undefined;
  return chat?.kind === 'pastime' && (c.PathFollow !== undefined || c.MoveGoal !== undefined);
}

/**
 * Idle is the planner's own verdict: its `IdleStand` marker stands while the drive ladder found the settler
 * no work, at its idle tail or waiting by an empty flag, as the original raises the note when the job
 * search fails. Everything else is busy, a standing settler included: a company chat, a stroke's rest, a
 * meal, a farmer waiting on its fields and a builder waiting at its site are all a rung that took it.
 */
export function occupationOf(snapshot: WorldSnapshot, e: SnapshotEntity): Occupation {
  const c = e.components;
  if (c.PlayerOrder !== undefined || c.Garrison !== undefined || isIndoorSettler(snapshot, c)) return 'busy';
  if (c.IdleStand !== undefined) return 'idle';
  return walksToPastimeChat(c) ? 'walking' : 'busy';
}

/** A unit on a DEFEND stance stands still on purpose. Added here: the original raises this note from a
 *  failed job attempt rather than from a poll, so it never has to tell standing still from idleness. */
export function holdsPost(e: SnapshotEntity): boolean {
  const stance = e.components.Stance as { mode?: unknown } | undefined;
  return num(stance?.mode) === systems.MILITARY_MODE.DEFEND;
}

/** True for a settler employed at a finished building; one waiting on a site still going up is working
 *  to plan. Quieter than the original, which asks only that the worker's house is not mid-upgrade and
 *  says nothing about employment. */
export function hasWorkplaceToWorkAt(snapshot: WorldSnapshot, e: SnapshotEntity): boolean {
  const workplace = workplaceOf(e);
  if (workplace === undefined) return false;
  const building = entityById(snapshot, workplace);
  return building !== undefined && building.components.UnderConstruction === undefined;
}

/** One of this seat's people; a child among them, since the sim starves children too. */
function isLocalPerson(e: SnapshotEntity, localPlayer: number): boolean {
  return e.components.Person !== undefined && ownerPlayerOf(e) === localPlayer;
}

/** One worker's run of workless sweeps, the post it held while running it up, and the last reason the
 *  sim gave for it. */
interface IdleStreak {
  readonly count: number;
  readonly atPost: boolean;
  reason: IdleReason | null;
}

/** Consecutive sweeps each worker has spent without work. */
class IdleStreaks {
  private counts = new Map<number, IdleStreak>();
  private next = new Map<number, IdleStreak>();

  begin(): void {
    this.next = new Map();
  }

  /** An idle sweep adds one and idle chatter's walk keeps the count, but taking or losing a post starts
   *  the run over: the two notes this feeds ask different questions. Returns the count after this sweep. */
  advance(entity: number, occupation: 'idle' | 'walking', atPost: boolean): number {
    const before = this.counts.get(entity);
    const kept = before !== undefined && before.atPost === atPost ? before : undefined;
    const count = (kept?.count ?? 0) + (occupation === 'idle' ? 1 : 0);
    this.next.set(entity, { count, atPost, reason: kept?.reason ?? null });
    return count;
  }

  /** The reason the newest landed diagnosis gives for the run `advance` just counted. No answer keeps
   *  the last one, since an ask still in flight is not a new reason; an answer with nothing in the way
   *  clears it. */
  reason(entity: number, answer: WorkAnswer | undefined): IdleReason | null {
    const streak = this.next.get(entity);
    if (answer !== undefined && streak !== undefined) streak.reason = idleReasonOf(answer.status);
    return streak?.reason ?? null;
  }

  /** A worker not advanced this sweep, busy or gone, starts over. */
  end(): void {
    this.counts = this.next;
  }

  /** The reason the last ended sweep held for `entity`, undefined for one it did not count. */
  readonly lastReason: IdleReasonReader = (entity) => this.counts.get(entity)?.reason;
}

/** Consecutive sweeps each woman's child order has found no food, so a single missed search raises
 *  nothing. */
class FoodWaits {
  private counts = new Map<number, number>();
  private next = new Map<number, number>();

  begin(): void {
    this.next = new Map();
  }

  /** Count one more sweep of `entity` waiting on food; returns the run so far. */
  advance(entity: number): number {
    const count = (this.counts.get(entity) ?? 0) + 1;
    this.next.set(entity, count);
    return count;
  }

  /** A woman not advanced this sweep starts over. */
  end(): void {
    this.counts = this.next;
  }
}

/** Which of this seat's settlers have held a workplace in their current trade, so the note about losing
 *  one can tell a razed post from a trade no workplace employs, such as the builder a former worker was
 *  retrained as. Scoped to this mount, so a reload starts the history over and the note waits for the
 *  next post a settler loses. */
class PostHistory {
  /** The trade each settler held its last post in. */
  private employed = new Map<number, number | undefined>();
  private seen = new Set<number>();

  /** Records this sweep's employment; returns whether the settler held a post in its current trade. */
  track(entity: number, atPost: boolean, jobType: number | undefined): boolean {
    this.seen.add(entity);
    if (atPost) this.employed.set(entity, jobType);
    else if (this.employed.has(entity) && this.employed.get(entity) !== jobType) this.employed.delete(entity);
    return this.employed.has(entity);
  }

  /** Forget the settlers gone from the world, so the map follows the seat's population. */
  end(): void {
    for (const entity of this.employed.keys()) {
      if (!this.seen.has(entity)) this.employed.delete(entity);
    }
    this.seen = new Set();
  }
}

/** A living settler whose pool has nearly run out, and that a script has not made unharmable. */
export function isDying(e: SnapshotEntity): boolean {
  const health = healthOf(e);
  return health !== undefined && !isInvulnerable(e) && systems.isNearDeath(health.hitpoints, health.max);
}

/** Share of the pool, per mille, a dying settler heals past the sim's near-death line before its note
 *  retires, so regeneration ticking across the line between blows does not flicker the card. On the
 *  5000 pool that is 250 hitpoints, about twenty seconds of regeneration. Approximation. */
export const DYING_NOTE_RETIRE_MARGIN_PER_MILLE = 50;
const PER_MILLE = 1000;

/** Whether a dying settler's note still stands: below the near-death line lifted by the retire margin. */
export function isStillDying(e: SnapshotEntity): boolean {
  const health = healthOf(e);
  if (health === undefined || isInvulnerable(e) || health.hitpoints <= 0) return false;
  const margin = Math.floor((health.max * DYING_NOTE_RETIRE_MARGIN_PER_MILLE) / PER_MILLE);
  return health.hitpoints <= margin || systems.isNearDeath(health.hitpoints - margin, health.max);
}

/** The sim's own lost marker, so a lost settler's note is back after a reload; the sim event that raised
 *  it first covers the seconds between sweeps. */
function isLost(e: SnapshotEntity): boolean {
  return e.components.LostWay !== undefined;
}

/** A jobless adult is never planned, so nothing feeds it and its bars pin without consequence. A monster
 *  holds no trade either, but its species plays it a job the planner runs. */
function isJobless(e: SnapshotEntity): boolean {
  return settlerJobType(e) === undefined && !isMonster(e);
}

/** Each note fires at the level the reserve table sets aside for marking a need to the player, which is
 *  the same level the original reads before raising these very messages. Only the heaviest hunger stage
 *  is raised; a dying settler's note stands in for both. */
function raiseNeeds(
  raiser: MessageRaiser,
  e: SnapshotEntity,
  tick: number,
  prayerNeeds: ReadonlySet<number>,
): void {
  const needs = settlerNeedsOf(e, tick);
  if (needs === undefined || isJobless(e)) return;
  const alert = systems.NEED_CRITICAL_THRESHOLD;
  if (!isDying(e)) {
    if (needs.hunger >= STARVING_HUNGER) raiser.settler(USER_MESSAGE_TYPE.starving, e);
    else if (needs.hunger >= alert) raiser.settler(USER_MESSAGE_TYPE.hungry, e);
  }
  if (needs.fatigue >= alert) raiser.settler(USER_MESSAGE_TYPE.tired, e);
  if (needs.piety >= alert && prayerNeeds.has(settlerJobType(e) ?? -1))
    raiser.settler(USER_MESSAGE_TYPE.wantsToPray, e);
}

/**
 * A settler close to death, whatever brought it there. The original reads the hitpoint margin alone, so
 * a wounded fighter is warned about as loudly as a starving one, and holds the note back for a
 * script-invulnerable settler and while one carries a healing draught. Approximation: the draught check
 * is left out, since a bearer drinks before falling to half its pool; only a draught put in its slot
 * after the wound, and not yet drunk, would have held the note back. The note retires on
 * {@link isStillDying}, past a margin above the line it is raised on.
 */
function raiseDying(raiser: MessageRaiser, e: SnapshotEntity): void {
  if (isDying(e)) raiser.settler(USER_MESSAGE_TYPE.willDie, e);
}

/**
 * A settler that held a workplace once and holds none now, with no flag yard standing in for it: what a
 * razed or released post leaves behind. Reading the loss rather than the bare absence keeps the note off
 * everyone no workplace ever employed, since the sim stamps every grown woman and civilian with a trade.
 * A trader works its route and never a workplace, so the post it held in an earlier trade is no loss to
 * tell of. Approximation: the original raises this from a task that went looking for a work
 * point and found none. One note per settler, so razing a whole district fills the strip with the crews
 * it put out of work.
 */
function lostItsWorkplace(e: SnapshotEntity, everEmployed: boolean): boolean {
  return everEmployed && !isTrader(e) && workplaceOf(e) === undefined && workFlagOf(e) === undefined;
}

function isTrader(e: SnapshotEntity): boolean {
  const job = settlerJobType(e);
  return job !== undefined && canonicalJobType(job) === JOB_TRADER;
}

/** A soldier stands between orders by trade, and one taken off a tower lost no work to speak of. */
function isSoldier(e: SnapshotEntity): boolean {
  const job = settlerJobType(e);
  return job !== undefined && isSoldierJob(job);
}

/** Whether the stall note speaks for this worker: its workshop runs no cycle, so the note naming why
 *  says more than one saying it has nothing to do. A gatherer posted there leaves the word to the stall
 *  note only while a stall stands; otherwise its own note names what keeps it from foraging. */
export function idleNoteHeldByStall(e: SnapshotEntity, stalls: StallReader | null): boolean {
  const workplace = restingWorkplaceOf(e, stalls);
  if (workplace === undefined || stalls === null) return false;
  if (!isGatherer(e)) return true;
  const verdict = stalls.verdict(workplace);
  return verdict !== null && verdict !== undefined;
}

/** A gatherer at a resting workshop with no stall speaks only for a reason the player can fix, so a
 *  pause on a full shelf stays silent. */
function idleNoteNeedsReason(e: SnapshotEntity, stalls: StallReader | null): boolean {
  return isGatherer(e) && restingWorkplaceOf(e, stalls) !== undefined;
}

/** The worker's workplace while it is a workshop running no cycle. */
function restingWorkplaceOf(e: SnapshotEntity, stalls: StallReader | null): number | undefined {
  const workplace = workplaceOf(e);
  return workplace !== undefined && stalls?.isResting(workplace) === true ? workplace : undefined;
}

export function isGatherer(e: SnapshotEntity): boolean {
  const job = settlerJobType(e);
  return job !== undefined && workerRoleOf(job) === 'gatherer';
}

/** A carrier with no pickup flag idles between loads while logistics runs as it should, so its pause is
 *  never the player's to fix and never holds a nothing-to-do note; only the panel says it has nothing to
 *  carry. */
export function idlesBetweenLoads(e: SnapshotEntity): boolean {
  const job = settlerJobType(e);
  return job !== undefined && workerRoleOf(job) === 'carrier' && e.components.HaulFlag === undefined;
}

/** What the idle notes read beside the snapshot. */
interface IdleNoteContext {
  readonly streaks: IdleStreaks;
  readonly posts: PostHistory;
  readonly stalls: StallReader | null;
  readonly asks: StatusAsks<WorkStatus> | null;
  readonly dismissed: NoteDismissed;
  readonly reminders: AssistantReminders | null;
  readonly naming: MessageNaming;
}

/** The note an idle adult earns: with a post to work at it has nothing to do, and names why, or its trade
 *  finds nothing to work; a field worker at its own flag speaks only for that; having lost a post it has
 *  nowhere to go. The diagnosis is first asked the
 *  sweep before the note, so the note's first text already has its answer, and never while the player has
 *  the note dismissed. */
function raiseIdleNote(
  raiser: MessageRaiser,
  snapshot: WorldSnapshot,
  e: SnapshotEntity,
  { streaks, posts, stalls, asks, dismissed, reminders, naming }: IdleNoteContext,
): void {
  const atPost = workplaceOf(e) !== undefined;
  // Tracked ahead of the early-outs, since a settler is at its post precisely while it looks busy.
  const everEmployed = posts.track(e.id, atPost, settlerJobType(e));
  // A monster holds no trade to be idle in.
  if (holdsPost(e) || isSoldier(e) || isMonster(e)) return;
  const occupation = occupationOf(snapshot, e);
  if (occupation === 'busy') return;
  const count = streaks.advance(e.id, occupation, atPost);
  const due = count >= IDLE_SWEEPS_BEFORE_MESSAGE;
  const posted = hasWorkplaceToWorkAt(snapshot, e);
  if (posted || worksAtOwnFlag(e)) {
    if (count < IDLE_SWEEPS_BEFORE_MESSAGE - 1) return;
    if (posted && (idleNoteHeldByStall(e, stalls) || idlesBetweenLoads(e))) return;
    const known = streaks.reason(e.id, undefined);
    if (dismissed(idleNotePending(e, known, snapshot.tick))) {
      // The reminder has its own dismissal, so a dismissed idle note does not silence it.
      if (due) reminders?.idleAtFlag(raiser, naming, e, known);
      return;
    }
    const reason = streaks.reason(e.id, asks?.status(e.id));
    if (!due) return;
    if (posted ? reason !== null || !idleNoteNeedsReason(e, stalls) : shortageTradeOf(reason) !== null) {
      raiser.idle(e, reason);
      reminders?.idleAtFlag(raiser, naming, e, reason);
    }
  } else if (!due) return;
  else if (lostItsWorkplace(e, everEmployed)) raiser.settler(USER_MESSAGE_TYPE.workplaceNotFound, e);
}

/** A gatherer, hunter or fisher working around its own flag rather than from a workplace. */
export function worksAtOwnFlag(e: SnapshotEntity): boolean {
  return workplaceOf(e) === undefined && e.components.WorkFlag !== undefined;
}

/** The child-order wait a note reports. The assistant's booking waiting on food is the assistant's to
 *  wait out, not an order the player gave, so only the panel shows it. */
export function familyNoteWaitOf(e: SnapshotEntity): ChildOrderWait | undefined {
  const wait = childOrderWaitOf(e);
  return wait === 'noFood' && e.components.AssistantChildOrder !== undefined ? undefined : wait;
}

/** A woman whose standing child order waits on something only the player can change; a food search
 *  must keep missing for {@link NO_FOOD_SWEEPS_BEFORE_MESSAGE} sweeps. */
function raiseFamilyBlock(
  raiser: MessageRaiser,
  snapshot: WorldSnapshot,
  e: SnapshotEntity,
  foodWaits: FoodWaits,
): void {
  const wait = familyNoteWaitOf(e);
  if (wait === undefined) return;
  if (wait === 'noFood' && foodWaits.advance(e.id) < NO_FOOD_SWEEPS_BEFORE_MESSAGE) return;
  const spouse = marriageOf(e)?.spouse;
  raiser.family(e, wait, spouse === undefined ? undefined : entityById(snapshot, spouse));
}

/**
 * The local player's messages read off the snapshot itself: pressing needs, a settler near death, an
 * idle worker, a child order that cannot start and, given `workshops`, a stalled workshop and the reason
 * an idle worker gives, given `sites`, a building site short of a material, and given `assistant`, the
 * assistant switches that are off while they have something to do. One pass over
 * the seat's own settlers per sweep interval, so the cost follows that crowd and the cadence rather than
 * the world's actors or the frame rate.
 */
export function createSnapshotMessageSource(
  localPlayer: number,
  workshops?: WorkshopSeam,
  sites?: SiteSeam,
  prayerNeeds: ReadonlySet<number> = new Set(),
  assistant?: AssistantReminderSeam,
): SnapshotMessageSource {
  let lastSweepTick: number | null = null;
  const streaks = new IdleStreaks();
  const posts = new PostHistory();
  const foodWaits = new FoodWaits();
  const asks = workshops === undefined ? null : new StatusAsks(workshops.workStatus);
  const stalls =
    workshops === undefined || asks === null
      ? null
      : new WorkshopStalls(localPlayer, workshops.types, asks, workshops.storage);
  const siteAsks = sites === undefined ? null : new StatusAsks(sites.supply);
  const shortages = siteAsks === null ? null : new SiteShortages(localPlayer, siteAsks);
  const reminders = assistant === undefined ? null : new AssistantReminders(assistant);
  const notDismissed: NoteDismissed = () => false;
  return {
    stalls,
    shortages,
    idleReasons: streaks.lastReason,
    assistantSwitches: reminders?.isOn ?? null,
    sweep: (snapshot, naming, dismissed = notDismissed) => {
      const since = lastSweepTick === null ? null : snapshot.tick - lastSweepTick;
      // A tick that moved backwards (a reload behind the same source) sweeps rather than waiting forever.
      if (since !== null && since >= 0 && since < SNAPSHOT_SWEEP_INTERVAL_TICKS) return NO_MESSAGES;
      lastSweepTick = snapshot.tick;
      const raiser = new MessageRaiser(snapshot, naming);
      const needsOn = needsRuleEnabled(snapshot);
      asks?.begin(snapshot.tick);
      siteAsks?.begin(snapshot.tick);
      // Ahead of the idle notes, which leave a stalled workshop's operators to its note.
      stalls?.sweep(snapshot, raiser, naming);
      shortages?.sweep(snapshot, raiser, naming);
      reminders?.sweep(raiser, naming);
      streaks.begin();
      foodWaits.begin();
      const idle: IdleNoteContext = { streaks, posts, stalls, asks, dismissed, reminders, naming };
      for (const e of settlersOwnedBy(snapshot, localPlayer)) {
        if (!isLocalPerson(e, localPlayer)) continue;
        if (needsOn) raiseNeeds(raiser, e, snapshot.tick, prayerNeeds);
        raiseDying(raiser, e);
        if (isLost(e)) raiser.settler(USER_MESSAGE_TYPE.lostWithoutSignposts, e);
        raiseFamilyBlock(raiser, snapshot, e, foodWaits);
        // The original gates only this note on age, alongside its player-type and vehicle checks.
        if (isAdult(e)) raiseIdleNote(raiser, snapshot, e, idle);
      }
      asks?.end();
      siteAsks?.end();
      streaks.end();
      foodWaits.end();
      posts.end();
      return raiser.out;
    },
  };
}
