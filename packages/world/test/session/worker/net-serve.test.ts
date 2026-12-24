import type { RelayLinkEvents } from '@open-northland/net-client';
import { TICKS_PER_SECOND } from '@open-northland/net-protocol';
import { LAG_BEHIND_MS } from '@open-northland/net-server';
import { expect, it } from 'vitest';
import type { FromNetWorker, ToNetWorker } from '../../../src/session/worker/net-protocol.js';
import { serveRelay, trailsRoom } from '../../../src/session/worker/net-serve.js';
import { RelayClientMirror } from '../../../src/session/worker/net-worker-client.js';

it("counts a client as catching up the room's past beyond the relay's lag at the requested speed", () => {
  const speed = 3;
  const lagTicks = (LAG_BEHIND_MS / 1000) * TICKS_PER_SECOND * speed;
  expect(trailsRoom({ behindTicks: lagTicks, speed })).toBe(false);
  expect(trailsRoom({ behindTicks: lagTicks + 1, speed })).toBe(true);
});

it('lets the runtime see the clock run on after whatever held it, and none of the ticks that follow', () => {
  const mirror = new RelayClientMirror('Ania', () => undefined);
  const told: string[] = [];
  let toWorker: (message: ToNetWorker<never>) => void = () => undefined;
  const relays: RelayLinkEvents[] = [];
  serveRelay<never, never>(
    {
      post: (message) => {
        const posted = message as FromNetWorker<never>;
        if (posted.kind !== 'message') return;
        told.push(posted.message.kind);
        if (posted.message.kind === 'frame') expect(posted.message.commands).toEqual([]);
        mirror.apply(posted.message);
      },
      listen: (receive) => {
        toWorker = (message) => receive(message, 0);
      },
      listenFailure: () => undefined,
      close: () => undefined,
    },
    () => {
      throw new Error('no world is built here');
    },
    (_url, events) => {
      relays.push(events);
      return { connected: true, send: () => true, close: () => undefined };
    },
  );
  toWorker({ kind: 'connect', url: 'ws://relay', token: 'token-0123456789abcdef', nick: 'Ania' });
  const [relay] = relays;
  const envelope = { v: 2, origin: 'player', player: 1, command: { kind: 'surrender' } };
  for (const message of [
    { kind: 'clock', tick: 9, speed: 3, paused: false, by: null, governed: null },
    { kind: 'countdown', ms: 5000, cause: 'resume' },
    { kind: 'waiting', for: [{ nick: 'Bjorn', reason: 'gone', voteAfterMs: 1 }] },
    { kind: 'waiting', for: [] },
  ])
    relay?.onMessage(message);
  expect(mirror.ranked.countdownOwed).toBe('resume');
  told.length = 0;
  relay?.onMessage({ kind: 'frame', tick: 9, commands: [{ envelope, sequence: 0 }] });
  relay?.onMessage({ kind: 'frame', tick: 10, commands: [] });
  expect(mirror.ranked.countdownOwed).toBeNull();
  expect(told).toEqual(['frame']);
});
