import { JOB_CARRIER, JOB_COLLECTOR, JOB_POTTER } from '@open-northland/content/catalog/jobs';
import { MISSION_BEHAVIOUR } from '@open-northland/data';
import type { WorldSnapshot } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { type Ent, settler, snapshotOf } from '../../../../../world/test/support/snapshot.js';
import { createMessageFeed } from '../../../../src/hud/tool-panel/messages/feed.js';
import { FightAreas } from '../../../../src/hud/tool-panel/messages/fight-areas.js';
import { NotedSettlers, notedSettlersOf } from '../../../../src/hud/tool-panel/messages/noted-settlers.js';
import {
  type PendingMessage,
  USER_MESSAGE_TYPE,
  type UserMessageType,
} from '../../../../src/hud/tool-panel/messages/types.js';
import type { StallReader } from '../../../../src/hud/tool-panel/messages/workshop-stalls.js';

const TICK = 100;
const IDLER = 1;
const STRUCK = 2;
const SILENCED = 3;
const DEAD = 4;
const HOUSE = 10;
/** The filter level that shows only the urgent notes. */
const URGENT_ONLY = 2;
const AT = { hx: 4, hy: 4 };

const silenced = (e: Ent): Ent => ({
  ...e,
  components: { ...e.components, MissionBehaviour: { flags: MISSION_BEHAVIOUR.NO_MESSAGES } },
});
const world = (tick = TICK): WorldSnapshot =>
  snapshotOf(
    [
      settler(IDLER, JOB_CARRIER, null),
      settler(STRUCK, JOB_CARRIER, null),
      silenced(settler(SILENCED, JOB_CARRIER, null)),
    ],
    tick,
  );

function pending(
  type: UserMessageType,
  subject: PendingMessage['subject'],
  about: number | null = null,
): PendingMessage {
  return {
    type,
    subject,
    at: AT,
    about,
    goodType: null,
    technologies: null,
    jobType: null,
  };
}
const ABOUT_IDLER = pending(USER_MESSAGE_TYPE.nothingToDo, { kind: 'settler', entity: IDLER });

/** A feed and its noted settlers, as the message centre holds them. */
function centre() {
  const feed = createMessageFeed();
  const fights = new FightAreas();
  const noted = new NotedSettlers();
  return {
    feed,
    fights,
    add: (m: PendingMessage) => feed.add(m, TICK, () => ({ short: '', full: '' })),
    strike: (victim: number, kind: 'settler' | 'building' = 'settler') =>
      fights.record({ victim, kind, at: AT, attacker: 1, tick: TICK }, 'settlement'),
    read: (snapshot: WorldSnapshot = world()): ReadonlySet<number> => {
      noted.update(feed, snapshot, fights, null);
      return noted.ids();
    },
  };
}

describe('NotedSettlers', () => {
  it('holds the settler a displayed note is about, until it is dismissed or filtered out', () => {
    const c = centre();
    c.add(ABOUT_IDLER);
    c.add(pending(USER_MESSAGE_TYPE.houseFinished, { kind: 'building', entity: HOUSE }));
    c.add(pending(USER_MESSAGE_TYPE.humanDied, null, DEAD));
    expect([...c.read()]).toEqual([IDLER]);

    c.feed.setLevel(URGENT_ONLY);
    expect([...c.read()]).toEqual([]);
    c.feed.setLevel(0);
    expect([...c.read()]).toEqual([IDLER]);
    c.feed.removeAll(TICK);
    expect([...c.read()]).toEqual([]);
  });

  it('holds the struck settlers of a fight while its card shows, and each new one it strikes', () => {
    const c = centre();
    const area = c.strike(HOUSE, 'building');
    c.strike(SILENCED);
    c.strike(DEAD);
    c.strike(STRUCK);
    expect([...c.read()]).toEqual([]);

    c.add(pending(USER_MESSAGE_TYPE.settlementAttacked, null, area.id));
    expect([...c.read()]).toEqual([STRUCK]);
    c.strike(IDLER);
    expect([...c.read()]).toEqual([STRUCK, IDLER]);
    c.feed.removeAll(TICK);
    expect([...c.read()]).toEqual([]);
  });

  it('holds the workers a stalled workshop’s or a full store’s note speaks for', () => {
    const SILENCED_POTTER = 12;
    const CARRIER = 13;
    const COLLECTOR = 16;
    const OTHER_COLLECTOR = 17;
    const [POTTERY, OTHER_POTTERY, POTTER, OTHER_POTTER] = [20, 21, 14, 15];
    const snapshot = snapshotOf([
      settler(POTTER, JOB_POTTER, POTTERY),
      silenced(settler(SILENCED_POTTER, JOB_POTTER, POTTERY)),
      settler(CARRIER, JOB_CARRIER, POTTERY),
      settler(COLLECTOR, JOB_COLLECTOR, POTTERY),
      settler(OTHER_POTTER, JOB_POTTER, OTHER_POTTERY),
      // Its workshop has no stall, so it speaks for itself.
      settler(OTHER_COLLECTOR, JOB_COLLECTOR, OTHER_POTTERY),
    ]);
    const GOOD = 24;
    const stalls: StallReader = {
      verdict: (building) => (building === POTTERY ? { reason: 'noInputSource', goodType: null } : null),
      isResting: () => true,
      storageFull: () => true,
      heldBackBy: (good) => (good === GOOD ? [POTTERY, OTHER_POTTERY] : []),
    };
    const notedFor = (note: PendingMessage): number[] => {
      const c = centre();
      c.add(note);
      return [...notedSettlersOf(c.feed.displayed(), snapshot, c.fights, stalls)];
    };

    expect(
      notedFor(pending(USER_MESSAGE_TYPE.productionStalled, { kind: 'building', entity: POTTERY })),
    ).toEqual([POTTER, COLLECTOR]);
    expect(notedFor(pending(USER_MESSAGE_TYPE.storageFull, null, GOOD))).toEqual([
      POTTER,
      COLLECTOR,
      OTHER_POTTER,
    ]);
  });

  it('follows a switch to another seat whose feed and fights stand at the same versions', () => {
    const noted = new NotedSettlers();
    const own = centre();
    own.add(ABOUT_IDLER);
    noted.update(own.feed, world(), own.fights, null);
    expect([...noted.ids()]).toEqual([IDLER]);

    const other = centre();
    other.add(pending(USER_MESSAGE_TYPE.nothingToDo, { kind: 'settler', entity: STRUCK }));
    expect(other.feed.version()).toBe(own.feed.version());
    noted.update(other.feed, world(), other.fights, null);
    expect([...noted.ids()]).toEqual([STRUCK]);
  });
});
