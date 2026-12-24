import { Relay } from '@open-northland/net-server';
import { HeadlessClient } from './headless-client.js';
import { EGYPT, FakeRankedHost, SARACEN } from './ranked-host.js';
import { RANKED_SEATS } from './ranked-room.js';
import { type Stage, settle } from './session-run.js';
import { buildTestWorld, restoreTestWorld } from './test-world.js';
import { type Link, seededRandom, VirtualClock, VirtualNetwork } from './virtual-network.js';

/** Two clients with a sim each in a ranked room over a virtual network. */

export const RANKED_LINK = { latencyMs: 60, jitterMs: 10 };
const SETTLE_MS = 400;

export interface RankedSession {
  readonly host: FakeRankedHost;
  readonly stage: Stage;
  readonly ania: HeadlessClient;
  readonly bjorn: HeadlessClient;
  readonly links: ReadonlyMap<HeadlessClient, Link>;
}

function client(nick: string, now: () => number): HeadlessClient {
  return new HeadlessClient({
    token: `${nick.toLowerCase()}-token-0123456789`,
    nick,
    buildWorld: buildTestWorld,
    restoreWorld: restoreTestWorld,
    now,
  });
}

/** Walk a random ranked room from its creation to the start of its game, with `draws` for the relay. */
export async function rankedSession(draws: readonly number[] = []): Promise<RankedSession> {
  const host = new FakeRankedHost();
  host.draws = [...draws];
  const clock = new VirtualClock();
  const relay = new Relay({ now: clock.now, ranked: host });
  const stage: Stage = { clock, relay, network: new VirtualNetwork(clock, relay, seededRandom(5)) };
  const [ania, bjorn] = [client('Ania', clock.now), client('Bjorn', clock.now)];
  const both = [ania, bjorn];
  const links = new Map(both.map((each) => [each, stage.network.link(each, RANKED_LINK)]));
  for (const each of both) each.hello();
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
    if (room === null) throw new Error('no room');
    each.tell({
      kind: 'rankedSetup',
      mapRevision: room.mapRevision,
      settings: room.settings,
      seats: RANKED_SEATS,
    });
  }
  settle(stage, SETTLE_MS);
  await Promise.all(both.map((each) => each.settled()));
  return { host, stage, ania, bjorn, links };
}
