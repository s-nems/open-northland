import { Relay } from '@open-northland/net-server';
import { HeadlessClient, type HeadlessClientOptions } from './headless-client.js';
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

type BuildWorld = HeadlessClientOptions['buildWorld'];

function client(nick: string, now: () => number, buildWorld: BuildWorld): HeadlessClient {
  return new HeadlessClient({
    token: `${nick.toLowerCase()}-token-0123456789`,
    nick,
    buildWorld,
    restoreWorld: restoreTestWorld,
    now,
  });
}

/** Walk a random ranked room from its creation to the start of its game, with `draws` for the relay. */
export async function rankedSession(
  draws: readonly number[] = [],
  buildWorld: BuildWorld = buildTestWorld,
): Promise<RankedSession> {
  const host = new FakeRankedHost();
  host.draws = [...draws];
  const clock = new VirtualClock();
  const relay = new Relay({ now: clock.now, ranked: host });
  const stage: Stage = { clock, relay, network: new VirtualNetwork(clock, relay, seededRandom(5)) };
  const [ania, bjorn] = [client('Ania', clock.now, buildWorld), client('Bjorn', clock.now, buildWorld)];
  const both = [ania, bjorn];
  const links = new Map(both.map((each) => [each, stage.network.link(each, RANKED_LINK)]));
  for (const each of both) each.hello();
  settle(stage, SETTLE_MS);
  ania.createRankedRoom({
    name: 'Wieczorem',
    choice: { kind: 'random' },
    nations: [EGYPT],
    ticket: host.ticket('Ania'),
  });
  settle(stage, SETTLE_MS);
  bjorn.joinRoom(ania.room?.id ?? '', undefined, { nations: [SARACEN], ticket: host.ticket('Bjorn') });
  settle(stage, SETTLE_MS);
  await startMatch(stage, ania, bjorn);
  return { host, stage, ania, bjorn, links };
}

/** Take two in an open random room to the start of their game. */
export async function startMatch(stage: Stage, ania: HeadlessClient, bjorn: HeadlessClient): Promise<void> {
  const both = [ania, bjorn];
  for (const each of both) each.setReady(true);
  settle(stage, SETTLE_MS);
  ania.veto(['wyspa']);
  bjorn.veto([]);
  settle(stage, SETTLE_MS);
  for (const each of both) {
    const { room } = each;
    if (room === null) throw new Error('no room');
    each.sendRankedSetup({ mapRevision: room.mapRevision, settings: room.settings, seats: RANKED_SEATS });
  }
  settle(stage, SETTLE_MS);
  await Promise.all(both.map((each) => each.settled()));
}
