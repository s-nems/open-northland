import { Relay } from '@open-northland/net-server';
import { HeadlessClient, type HeadlessClientOptions } from './headless-client.js';
import { EGYPT, FakeRankedHost, RANKED_SETTINGS, SARACEN } from './ranked-host.js';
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

/** Walk a ranked room from its creation over the vetoes to the start of its game, with `draws` for the
 *  relay. */
export async function rankedSession(
  draws: readonly number[] = [],
  buildWorld: BuildWorld = buildTestWorld,
  speed: number = RANKED_SETTINGS.speeds[0],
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
  ania.createRankedRoom({ name: 'Wieczorem', ticket: host.ticket('Ania') });
  settle(stage, SETTLE_MS);
  bjorn.joinRoom(ania.room?.id ?? '', undefined, host.ticket('Bjorn'));
  settle(stage, SETTLE_MS);
  ania.setNations([EGYPT]);
  bjorn.setNations([SARACEN]);
  ania.setRankedRules({ choice: { kind: 'veto' }, speed });
  settle(stage, SETTLE_MS);
  for (const each of both) each.setReady(true, each.room?.ranked?.rulesRevision);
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
  return { host, stage, ania, bjorn, links };
}
