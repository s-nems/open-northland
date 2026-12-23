import type { RoomState, RoomSummary } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { hallRooms } from '../../../../../src/entries/main-menu/network/hall/model.js';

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

describe('server hall', () => {
  it('splits joinable rooms from running games and leaves abandoned ones out', () => {
    const { open, running } = hallRooms([
      room('a', 'Lobby'),
      room('b', 'Game', 'running'),
      { ...room('d', 'Abandoned', 'running'), members: [] },
    ]);
    expect(open.map((entry) => entry.id)).toEqual(['a']);
    expect(running.map((entry) => entry.id)).toEqual(['b']);
  });
});
