import { entityById, type WorldSnapshot } from '@open-northland/sim';
import { isSilenced, staffOf } from '@open-northland/world/game/snapshot/index';
import { MESSAGE_LIFETIME_TICKS, type MessageFeed } from './feed.js';
import { type FightAreas, isFightNote } from './fight-areas.js';
import { idleNoteHeldByStall, isGatherer, SNAPSHOT_SWEEP_INTERVAL_TICKS } from './from-snapshot.js';
import { USER_MESSAGE_TYPE, type UserMessage } from './types.js';
import { isCraftsman, type StallReader } from './workshop-stalls.js';

/**
 * The settlers `notes` are about. Original behavior: every person struck and every worker that fails to
 * make or store a product has a message of their own. One note of ours speaks for all of them, so here
 * it is about each: the settlers struck in its fight, as long as a message of their own would last, and
 * the craftsmen and gatherers of the workshops it tells of. Any other note about a building, a vehicle,
 * a death or another player is about nobody.
 */
export function notedSettlersOf(
  notes: readonly UserMessage[],
  snapshot: WorldSnapshot,
  fights: FightAreas,
  stalls: StallReader | null,
): ReadonlySet<number> {
  const ids = new Set<number>();
  const addWorkers = (workshop: number): void => {
    for (const worker of staffOf(snapshot, workshop)) {
      const spokenFor = isCraftsman(worker) || (isGatherer(worker) && idleNoteHeldByStall(worker, stalls));
      if (spokenFor && !isSilenced(worker)) ids.add(worker.id);
    }
  };
  for (const m of notes) {
    if (m.subject?.kind === 'settler') ids.add(m.subject.entity);
    else if (isFightNote(m)) {
      for (const [id, hitTick] of fights.settlerHits(m.about)) {
        if (snapshot.tick - hitTick >= MESSAGE_LIFETIME_TICKS) continue;
        const e = entityById(snapshot, id);
        if (e !== undefined && !isSilenced(e)) ids.add(id);
      }
    } else if (m.type === USER_MESSAGE_TYPE.productionStalled && m.subject !== null) {
      addWorkers(m.subject.entity);
    } else if (m.type === USER_MESSAGE_TYPE.storageFull && m.about !== null) {
      for (const workshop of stalls?.heldBackBy(m.about) ?? []) addWorkers(workshop);
    }
  }
  return ids;
}

/** {@link notedSettlersOf} the notes a feed displays, read again when those change, when a fight strikes
 *  someone new, and once a sweep for the workshops' staff and the hits grown old. */
export class NotedSettlers {
  private held: ReadonlySet<number> = new Set();
  private feed: MessageFeed | null = null;
  private feedVersion = 0;
  private fights: FightAreas | null = null;
  private victimRevision = 0;
  private tick = 0;

  /** The same set until it is read again. */
  ids(): ReadonlySet<number> {
    return this.held;
  }

  update(feed: MessageFeed, snapshot: WorldSnapshot, fights: FightAreas, stalls: StallReader | null): void {
    const age = snapshot.tick - this.tick;
    if (
      feed === this.feed &&
      feed.version() === this.feedVersion &&
      fights === this.fights &&
      fights.victimRevision() === this.victimRevision &&
      // A tick that moved backwards (a reload behind the same centre) is read again too.
      age >= 0 &&
      age < SNAPSHOT_SWEEP_INTERVAL_TICKS
    ) {
      return;
    }
    this.feed = feed;
    this.feedVersion = feed.version();
    this.fights = fights;
    this.victimRevision = fights.victimRevision();
    this.tick = snapshot.tick;
    this.held = notedSettlersOf(feed.displayed(), snapshot, fights, stalls);
  }
}
