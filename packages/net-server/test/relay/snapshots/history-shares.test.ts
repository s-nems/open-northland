import { TICK_MS } from '@open-northland/net-protocol';
import { expect, it } from 'vitest';
import { MAX_COMMAND_HISTORY_BYTES } from '../../../src/relay/snapshots/catch-up.js';
import { ackThrough, startedRoom } from '../../support/message-stage.js';

/** The players of a room share what its recovery history takes of orders. */

const SHARE_BYTES = MAX_COMMAND_HISTORY_BYTES / 2;
const FLOOD_BYTES = 400 * 1024;
/** Orders of `FLOOD_BYTES` that fit what one of the two players may fill. */
const SHARE_ORDERS = Math.floor(SHARE_BYTES / FLOOD_BYTES);

const flood = (player: number, fromTick: number) => ({
  kind: 'command',
  envelope: { v: 2, origin: 'player', player, command: { kind: 'noise', pad: 'x'.repeat(FLOOD_BYTES) } },
  fromTick,
});

it('refuses the orders of a player who fills its share while every request for a snapshot goes unanswered, and nobody else’s', () => {
  const s = startedRoom();
  let requestedAfter: number | null = null;
  for (let order = 1; order <= SHARE_ORDERS + 1; order++) {
    const tick = s.a.last('frame')?.tick ?? 0;
    s.b.send(flood(1, tick));
    s.advance(TICK_MS);
    for (const peer of [s.a, s.b]) ackThrough(peer, tick + 1, tick + 1);
    if (s.a.of('snapshotRequest').length + s.b.of('snapshotRequest').length > 0) requestedAfter ??= order;
  }
  expect(s.b.last('rejected')?.reason).toEqual({ code: 'commandBudget' });
  // A snapshot asked for at half of the share still has the other half to arrive in.
  expect(requestedAfter).toBeLessThan((SHARE_ORDERS * 3) / 4);
  for (let order = 1; order <= SHARE_ORDERS; order++) {
    s.a.send(flood(0, s.a.last('frame')?.tick ?? 0));
    s.advance(TICK_MS);
  }
  expect(s.a.of('rejected')).toEqual([]);
  expect(s.relay.roomCount).toBe(1);
});
