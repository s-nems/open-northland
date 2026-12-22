import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import type { RoomSettings } from '@open-northland/net-protocol';
import { Relay } from '@open-northland/net-server';
import { adminCommand, components, fx, playerCommand, Simulation } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { testContent } from '../../../../sim/test/fixtures/content.js';
import { HeadlessClient } from '../../support/headless-client.js';
import { assembleRoom, runFor, type Stage } from '../../support/session-run.js';
import { restoreTestWorld } from '../../support/test-world.js';
import { seededRandom, VirtualClock, VirtualNetwork } from '../../support/virtual-network.js';

const SETTINGS: RoomSettings = {
  name: 'result',
  world: { kind: 'scene', sceneId: 'result' },
  seed: 7,
  rules: NO_RULE_OVERRIDES,
  speed: 1,
};
const SEATS = [
  { player: 0, mode: 'idle', claimable: true, offers: ['idle', 'computer', 'absent'], color: 0 },
  { player: 1, mode: 'idle', claimable: true, offers: ['idle', 'computer', 'absent'], color: 1 },
  { player: 2, mode: 'idle', claimable: true, offers: ['idle', 'computer', 'absent'], color: 2 },
] as const;
const LINK = { latencyMs: 80, jitterMs: 50 };
const SETTLE = 500;
function stage(): Stage {
  const clock = new VirtualClock(),
    relay = new Relay({ now: clock.now });
  return { clock, relay, network: new VirtualNetwork(clock, relay, seededRandom(33)) };
}
function buildWorld(localDefeat = false): Simulation {
  const sim = new Simulation({ seed: 7, content: testContent() });
  sim.enqueueSetup({ kind: 'setMatchParticipants', players: localDefeat ? [0, 1, 2] : [0, 1] });
  const players = localDefeat ? [1, 2] : [0, 1];
  let target = null;
  for (const player of players) {
    const entity = sim.world.create();
    components.addPerson(sim.world, entity, {
      tribe: 1,
      jobType: null,
      hunger: fx.fromInt(0),
      fatigue: fx.fromInt(0),
      piety: fx.fromInt(0),
      enjoyment: fx.fromInt(0),
    });
    sim.world.add(entity, components.Owner, { player });
    sim.world.add(entity, components.Health, { hitpoints: 100, max: 100 });
    target = entity;
  }
  sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
  sim.run(749);
  if (!localDefeat && target !== null) sim.enqueue(adminCommand({ kind: 'debugKill', target }));
  return sim;
}
function client(nick: string, localDefeat = false) {
  return new HeadlessClient({
    token: `${nick}-0123456789abcdef`,
    nick,
    buildWorld: async () => buildWorld(localDefeat),
    restoreWorld: restoreTestWorld,
  });
}
async function assembled(localDefeat = false) {
  const s = stage(),
    a = client('Ania', localDefeat),
    b = client('Bartek', localDefeat);
  const links = [s.network.link(a, LINK), s.network.link(b, LINK)];
  await assembleRoom(s, [a, b], { settings: SETTINGS, seats: SEATS, seatOf: (i) => i, settleMs: SETTLE });
  return { s, a, b, links };
}
describe('terminal real relayed worlds', () => {
  it('agrees on the result tick despite frames already in flight, then plays on in step', async () => {
    const { s, a, b } = await assembled();
    await runFor(s, [a, b], 3000);
    expect(a.endedTick).toBe(750);
    expect(b.endedTick).toBe(750);
    expect(a.sim?.matchEnded()).toBe(true);
    a.submit(
      playerCommand(0, {
        kind: 'setAssistantCounter',
        player: 0,
        counter: 'extraMen',
        value: 3,
        infinite: false,
      }),
    );
    await runFor(s, [a, b], 1000);
    a.setPaused(true);
    await runFor(s, [a, b], 1000);
    expect(a.room?.state).toBe('running');
    expect(a.tick).toBeGreaterThan(750);
    expect(b.tick).toBe(a.tick);
    expect(b.sim?.assistantCounters(0).extraMen).toMatchObject({ value: 3 });
    expect(b.sim?.hashState()).toBe(a.sim?.hashState());
    expect([...a.rejections, ...b.rejections, ...a.desyncs, ...b.desyncs]).toEqual([]);
  });
});
