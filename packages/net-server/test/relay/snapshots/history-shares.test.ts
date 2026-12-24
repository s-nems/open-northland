import { TICK_MS } from '@open-northland/net-protocol';
import { expect, it } from 'vitest';
import { CatchUpStore, MAX_COMMAND_HISTORY_BYTES } from '../../../src/relay/snapshots/catch-up.js';
import { ackThrough, startedRoom } from '../../support/message-stage.js';
import { play, runningMatch } from '../../support/ranked-match.js';

const HALF_BYTES = MAX_COMMAND_HISTORY_BYTES / 2;
const FLOOD_BYTES = 400 * 1024;
const HALF_ORDERS = Math.floor(HALF_BYTES / FLOOD_BYTES);
const SECOND_MS = 1000;
/** Long enough for a player's own budget to let more than half of the history through. */
const FLOOD_SECONDS = 100;

const envelope = (player: number) => ({
  v: 2,
  origin: 'player' as const,
  player,
  command: { kind: 'noise', pad: 'x'.repeat(FLOOD_BYTES) },
});
const flood = (player: number, fromTick: number) => ({
  kind: 'command',
  envelope: envelope(player),
  fromTick,
});

it('keeps an equal part of the history for each sharer and asks for a snapshot at half of one part', () => {
  const store = new CatchUpStore(2);
  let refreshAfter: number | null = null;
  for (let tick = 1; tick <= HALF_ORDERS; tick++) {
    store.record({ tick, commands: [{ sequence: tick, envelope: envelope(1) }] }, 0);
    if (store.needsRefresh(0)) refreshAfter ??= tick;
  }
  expect(store.roomFor(1).own).toBeLessThan(FLOOD_BYTES);
  expect(store.roomFor(0).own).toBe(HALF_BYTES);
  expect(refreshAfter).toBeLessThan((HALF_ORDERS * 3) / 4);
});

it('lets one player of an ordinary room fill more than an equal part', () => {
  const s = startedRoom();
  for (let order = 1; order <= HALF_ORDERS + 1; order++) {
    const tick = s.a.last('frame')?.tick ?? 0;
    s.b.send(flood(1, tick));
    s.advance(TICK_MS);
    for (const peer of [s.a, s.b]) ackThrough(peer, tick + 1, tick + 1);
  }
  expect(s.b.of('rejected')).toEqual([]);
});

it('stops a ranked player at an equal part while nobody answers the requests for a snapshot', () => {
  const s = runningMatch();
  let admitted = 0;
  for (let second = 0; second < FLOOD_SECONDS; second++) {
    const refused = s.b.of('rejected').length;
    s.b.send(flood(1, s.b.last('frame')?.tick ?? 0));
    if (s.b.of('rejected').length === refused) admitted += FLOOD_BYTES;
    play(s, [s.a, s.b], SECOND_MS);
  }
  expect(admitted).toBeGreaterThan(HALF_BYTES - 2 * FLOOD_BYTES);
  expect(admitted).toBeLessThanOrEqual(HALF_BYTES);
});
