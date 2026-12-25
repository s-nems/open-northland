import {
  MAX_OFFICIAL_ROOMS,
  MAX_PRESENCE_ENTRIES,
  type OfficialPlayer,
  type OfficialSyncRequest,
  type RoomSummary,
} from '@open-northland/net-protocol';
import { beforeEach, describe, expect, it } from 'vitest';
import { RelayExchange } from '../../../src/ranked/link/exchange.js';
import type { OfficialRelay } from '../../../src/ranked/link/relays.js';

const NOW = Date.UTC(2026, 11, 25, 20);
const relay = (id: string): OfficialRelay => ({
  id,
  region: 'eu',
  url: `wss://${id}.example`,
  publicKey: 'A'.repeat(43),
});
const [EU, NA, AP, ASKING] = [relay('eu'), relay('na'), relay('ap'), relay('asking')] as const;
const crowd = <T>(count: number, one: (i: number) => T): readonly T[] =>
  Array.from({ length: count }, (_, i) => one(i));
const room = (id: string): RoomSummary => ({
  id,
  name: 'Evening',
  state: 'lobby',
  members: ['Ann'],
  seats: 2,
  world: { kind: 'map', mapId: 'first' },
  locked: false,
  playedMs: null,
});
const said = (body: Partial<OfficialSyncRequest>) => ({ rooms: [], players: null, chat: [], ...body });

describe('what one relay may say to the others', () => {
  /** What the accounts are called today. */
  const names = new Map<string, string | null>([
    ['ann', 'Ann'],
    ['bea', null],
  ]);
  let exchange: RelayExchange;
  beforeEach(() => {
    exchange = new RelayExchange(
      [EU, NA, AP, ASKING],
      () => 0,
      () => NOW,
      (account) => names.get(account),
    );
  });

  it('calls a player as the account is called, and knows no account that the server does not', () => {
    const calls = (account: string) => ({ nick: 'Admin', account });
    const all = ['ann', 'bea', 'nobody'].map(calls);
    const players = {
      revision: 'one',
      online: [...all.map((player) => ({ ...player, room: null })), { nick: 'Cid', room: null }],
      recent: all.map((visit) => ({ ...visit, at: NOW })),
    };
    exchange.take(EU, said({ players }));
    const told = exchange.lobbiesFor(NA, null).players;
    expect(told?.online.map(({ nick }) => nick)).toEqual(['Ann', 'Cid']);
    expect(told?.recent.map(({ nick }) => nick)).toEqual(['Ann']);
  });

  it('has nothing said or seen later than now', () => {
    const at = NOW + 60 * 60_000;
    const players = { revision: 'one', online: [], recent: [{ nick: 'Cid', at }] };
    exchange.take(EU, said({ players, chat: [{ id: 'l1', from: 'Cid', text: 'hello', at }] }));
    expect(exchange.lobbiesFor(NA, null).players?.recent).toEqual([{ nick: 'Cid', at: NOW }]);
    expect(exchange.linesFor(NA, null).chat).toMatchObject([{ text: 'hello', at: NOW }]);
  });

  it('leaves each relay a share of the lists, however much another one brings', () => {
    const players = (prefix: string, count: number) => ({
      revision: prefix,
      online: crowd(count, (i): OfficialPlayer => ({ nick: `${prefix}${i}`, room: null })),
      recent: [],
    });
    const few = 10;
    exchange.take(
      EU,
      said({
        rooms: crowd(MAX_OFFICIAL_ROOMS, (i) => room(`${i}`)),
        players: players('eu', MAX_PRESENCE_ENTRIES),
      }),
    );
    exchange.take(
      NA,
      said({ rooms: crowd(MAX_OFFICIAL_ROOMS, (i) => room(`${i}`)), players: players('na', few) }),
    );
    exchange.take(AP, said({ rooms: crowd(few, (i) => room(`${i}`)), players: players('ap', few) }));
    const told = exchange.lobbiesFor(ASKING, null);
    const of = (id: string, list: readonly { readonly relay: string }[] = []): number =>
      list.filter((one) => one.relay === id).length;
    expect(told.players?.online).toHaveLength(MAX_PRESENCE_ENTRIES);
    for (const id of ['na', 'ap']) expect(of(id, told.players?.online)).toBe(few);
    expect(of('ap', told.rooms)).toBe(few);
    expect(Math.abs(of('eu', told.rooms) - of('na', told.rooms))).toBeLessThanOrEqual(1);
  });
});
