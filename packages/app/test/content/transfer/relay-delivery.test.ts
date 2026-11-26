import type { Server } from 'node:net';
import { type RelayHost, startRelayHost } from '@open-northland/net-server';
import { describe, expect, it } from 'vitest';
import {
  joinAskLeave,
  mapAtCap,
  type Player,
  player,
  throttledLink,
  until,
  withRelayBeforeTheWaitingList,
} from '../../support/relay-delivery.js';

const MBIT = 1_000_000;
/** Join, ask and leave cycles: the creator was closed at the fourth, with a copy at the cap each time. */
const LOOPS = 6;
/** Long enough for the creator to write a copy at the cap and the relay to refuse it for no one. */
const LOOP_PAUSE_MS = 3_000;
/** Long enough for a copy at the cap to go up and come down at 10 Mbit/s, with room to spare. */
const DELIVERY_TIMEOUT_MS = 120_000;

describe.each([
  ['before the waiting list', true],
  ['with the waiting list', false],
])('a room map at the cap over a relay %s', (_, before) => {
  it('reaches the first to ask on 10 Mbit/s and one joining after the copy on 25 Mbit/s, closing no one', async () => {
    const restore = before ? withRelayBeforeTheWaitingList() : () => undefined;
    const host: RelayHost = await startRelayHost({ port: 0, host: '127.0.0.1' });
    const links: Server[] = [];
    const players: Player[] = [];
    const link = async (bitsPerSecond: number) => {
      const made = await throttledLink(host.port, bitsPerSecond);
      links.push(made.server);
      return made.port;
    };
    try {
      const map = await mapAtCap();
      const creator = await player(await link(25 * MBIT), 'Ania', { map });
      players.push(creator);
      await until(() => creator.roomId() !== null, DELIVERY_TIMEOUT_MS);
      const roomId = creator.roomId() ?? '';
      const first = await player(await link(10 * MBIT), 'Bartek', { roomId });
      players.push(first);
      await until(() => first.verifiedAt() !== null || first.closed() !== null, DELIVERY_TIMEOUT_MS);
      const late = await player(await link(25 * MBIT), 'Cezary', { roomId });
      players.push(late);
      await until(() => late.verifiedAt() !== null || late.closed() !== null, DELIVERY_TIMEOUT_MS);
      expect(players.map((each) => each.closed())).toEqual(players.map(() => null));
      expect([first.verifiedAt(), late.verifiedAt()]).not.toContain(null);
      expect(players.flatMap((each) => each.errors)).toEqual([]);
    } finally {
      restore();
      for (const each of players) each.leave();
      for (const server of links) server.close();
      await host.close();
    }
  }, 300_000);
});

describe.each([
  ['before the waiting list', true],
  ['with the waiting list', false],
])('a creator over a relay %s', (_, before) => {
  it('uploads at most twice for a member that joins, asks and leaves before every copy lands', async () => {
    const restore = before ? withRelayBeforeTheWaitingList() : () => undefined;
    const host: RelayHost = await startRelayHost({ port: 0, host: '127.0.0.1' });
    const players: Player[] = [];
    try {
      const map = await mapAtCap();
      const creator = await player(host.port, 'Ania', { map });
      players.push(creator);
      await until(() => creator.roomId() !== null, DELIVERY_TIMEOUT_MS);
      await joinAskLeave(host.port, creator.roomId() ?? '', LOOPS, LOOP_PAUSE_MS);
      expect(creator.closed()).toBeNull();
      expect(creator.uploads()).toBeLessThanOrEqual(2);
    } finally {
      restore();
      for (const each of players) each.leave();
      await host.close();
    }
  }, 300_000);
});
