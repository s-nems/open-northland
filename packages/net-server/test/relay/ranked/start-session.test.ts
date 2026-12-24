import { Relay } from '@open-northland/net-server';
import { describe, expect, it } from 'vitest';
import { HeadlessClient } from '../../support/headless-client.js';
import { EGYPT, FakeRankedHost, SARACEN } from '../../support/ranked-host.js';
import { RANKED_SEATS } from '../../support/ranked-room.js';
import { runUntil, type Stage, settle } from '../../support/session-run.js';
import { buildTestWorld, restoreTestWorld } from '../../support/test-world.js';
import { seededRandom, VirtualClock, VirtualNetwork } from '../../support/virtual-network.js';

/** Two clients with a sim each walk a random ranked room from its creation into the running game. */

const LINK = { latencyMs: 60, jitterMs: 10 };
const SETTLE_MS = 400;
const UNTIL_TICK = 60;
const SEED = 4711;

function client(nick: string): HeadlessClient {
  return new HeadlessClient({
    token: `${nick.toLowerCase()}-token-0123456789`,
    nick,
    buildWorld: buildTestWorld,
    restoreWorld: restoreTestWorld,
  });
}

describe('a ranked game', () => {
  it('starts by itself once both sent the same setup, and runs in step on the drawn seed', async () => {
    const host = new FakeRankedHost();
    // Of the two maps left the second, its first pair, the sides swapped, one nation each, the seed.
    host.draws = [1, 0, 1, 0, 0, SEED];
    const clock = new VirtualClock();
    const relay = new Relay({ now: clock.now, ranked: host });
    const stage: Stage = { clock, relay, network: new VirtualNetwork(clock, relay, seededRandom(5)) };
    const [ania, bjorn] = [client('Ania'), client('Bjorn')];
    const both = [ania, bjorn];
    for (const each of both) {
      stage.network.link(each, LINK);
      each.hello();
    }
    settle(stage, SETTLE_MS);
    ania.tell({
      kind: 'createRankedRoom',
      name: 'Wieczorem',
      choice: { kind: 'random' },
      nations: [EGYPT],
      ticket: host.ticket('Ania'),
    });
    settle(stage, SETTLE_MS);
    bjorn.tell({
      kind: 'joinRoom',
      roomId: ania.room?.id ?? '',
      nations: [SARACEN],
      ticket: host.ticket('Bjorn'),
    });
    settle(stage, SETTLE_MS);
    for (const each of both) each.setReady(true);
    settle(stage, SETTLE_MS);
    ania.tell({ kind: 'veto', maps: ['wyspa'] });
    bjorn.tell({ kind: 'veto', maps: [] });
    settle(stage, SETTLE_MS);
    for (const each of both) {
      const { room } = each;
      expect(room?.ranked).toMatchObject({ phase: 'setup', mapId: 'brody' });
      if (room === null) throw new Error('no room');
      const { settings, mapRevision } = room;
      each.tell({ kind: 'rankedSetup', mapRevision, settings, seats: RANKED_SEATS });
    }
    settle(stage, SETTLE_MS);
    await Promise.all(both.map((each) => each.settled()));

    expect(both.map((each) => each.session)).toMatchObject([
      { duel: true, seed: SEED, localSeat: 1, speed: 3, rules: { peace: 45 } },
      { duel: true, seed: SEED, localSeat: 0, speed: 3, rules: { peace: 45 } },
    ]);
    const captures = await runUntil(stage, both, UNTIL_TICK);
    expect(captures.get(ania)?.hash).toBe(captures.get(bjorn)?.hash);
    expect(both.flatMap((each) => [...each.rejections, ...each.errors, ...each.desyncs])).toEqual([]);
  });
});
