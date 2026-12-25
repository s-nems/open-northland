import type { RoomState, RoomSummary } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import {
  hallRooms,
  officialRooms,
  onlineRows,
} from '../../../../../src/entries/main-menu/network/hall/model.js';
import { pingQuality } from '../../../../../src/entries/main-menu/network/server/region-mark.js';

function room(id: string, name: string, state: RoomState = 'lobby'): RoomSummary {
  return {
    id,
    name,
    state,
    members: ['Ania'],
    seats: 4,
    world: { kind: 'map', mapId: 'magiczny_las' },
    locked: false,
    playedMs: null,
  };
}

/** By her nick alone. */
const ANIA = { nick: 'Ania', account: null };

describe('hall', () => {
  it('splits joinable rooms from running games and leaves abandoned ones out', () => {
    const { open, running } = hallRooms([
      room('a', 'Lobby'),
      room('b', 'Game', 'running'),
      { ...room('d', 'Abandoned', 'running'), members: [] },
    ]);
    expect(open.map((entry) => entry.room.id)).toEqual(['a']);
    expect(running.map((entry) => entry.room.id)).toEqual(['b']);
  });

  it('lists the ranked rooms of every relay first, each with the relay it is on', () => {
    const ranked = { choice: { kind: 'veto' }, mapId: null, speed: 3, rating: 1500, account: 'a' } as const;
    const { open } = hallRooms(
      [room('a', 'Alpha'), { ...room('b', 'Zulu'), ranked }],
      [{ relay: 'na', url: 'wss://na.test', room: { ...room('c', 'Mike'), ranked } }],
    );
    expect(open.map(({ room: { id }, on }) => [id, on?.relay ?? null])).toEqual([
      ['c', 'na'],
      ['b', null],
      ['a', null],
    ]);
  });

  it('puts the far rooms behind the near ones of their kind, without sorting by region', () => {
    const ranked = { choice: { kind: 'veto' }, mapId: null, speed: 3, rating: 1500, account: 'a' } as const;
    const at = (relay: string, one: RoomSummary) => ({ relay, url: `wss://${relay}.test`, room: one });
    const pings: Record<string, number | null> = { eu: 23, na: 126, ap: 269 };
    const order = (): readonly string[] =>
      hallRooms(
        [room('eu1', 'Alpha'), room('eu2', 'Mike')],
        [
          at('na', room('na1', 'Bravo')),
          at('ap', room('ap1', 'Aardvark')),
          at('ap', { ...room('ap2', 'Zulu'), ranked }),
        ],
        ({ on }) => pingQuality(pings[on?.relay ?? 'eu']),
      ).open.map((entry) => entry.room.id);
    expect(order()).toEqual(['ap2', 'eu1', 'na1', 'eu2', 'ap1']);
    pings.na = null;
    expect(order()).toEqual(['ap2', 'eu1', 'eu2', 'ap1', 'na1']);
  });

  it('leaves out a room another relay is said to have at an address that is not on the list', () => {
    const relays = [
      { id: 'eu', url: 'wss://eu.test' },
      { id: 'na', url: 'wss://na.test' },
    ];
    const remote = (relay: string, url: string) => ({ relay, url, room: room('r', 'Duel') });
    expect(officialRooms([remote('na', 'wss://evil.test'), remote('eu', 'wss://NA.test/')], relays)).toEqual([
      remote('na', 'wss://na.test'),
    ]);
    expect(officialRooms([remote('na', 'wss://na.test')], [])).toEqual([]);
  });

  it('shows a player in the room of a decided match there, not as looking for a game', () => {
    const online = [
      { nick: 'Ania', room: null },
      { nick: 'Bjorn', room: 'decided', roomName: 'Evening' },
      { nick: 'Celina', room: 'a' },
    ];
    expect(onlineRows(online, [room('a', 'Duel', 'running')], [], ANIA).map(({ where }) => where)).toEqual([
      { kind: 'hall' },
      { kind: 'lobby', room: 'Evening' },
      { kind: 'playing', room: 'Duel' },
    ]);
  });

  it('takes a nick here for the player, and the same one on another relay for somebody else', () => {
    const online = [
      { nick: 'Ania', room: 'a' },
      { nick: 'Ania', relay: 'na', room: 'a' },
      { nick: 'Quinn', relay: 'na', room: null },
    ];
    const remote = [{ relay: 'na', url: 'wss://na.test', room: room('a', 'Over there') }];
    const rows = onlineRows(online, [room('a', 'Here')], remote, ANIA);
    expect(rows.map(({ self, relay, where }) => [self, relay, where])).toEqual([
      [true, null, { kind: 'lobby', room: 'Here' }],
      [false, 'na', { kind: 'hall' }],
      [false, 'na', { kind: 'lobby', room: 'Over there' }],
    ]);
  });

  it('finds the player by their account wherever it is listed, whatever number this connection got', () => {
    const online = [
      { nick: 'Ania', relay: 'na', room: null },
      { nick: 'Quinn', room: null },
    ];
    const selves = (self: Parameters<typeof onlineRows>[3]) =>
      onlineRows(online, [], [], self)
        .filter((row) => row.self)
        .map(({ nick }) => nick);
    expect(selves({ nick: 'Ania#2', account: 'Ania' })).toEqual(['Ania']);
    // Renamed in another page, which this one learns from its relay alone.
    expect(selves({ nick: 'Quinn', account: 'Before' })).toEqual(['Quinn']);
  });
});
