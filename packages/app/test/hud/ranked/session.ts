import { type RankedSession, RelayState } from '@open-northland/net-client';
import type { RankedPlayerView, RankedRoomView } from '@open-northland/net-protocol';

/** A ranked match between Ania, whose client reads it, and Bjorn. */

export const rankedPlayer = (nick: string, change: Partial<RankedPlayerView> = {}): RankedPlayerView => ({
  nick,
  inside: true,
  gaveUp: false,
  account: `account-${nick}`,
  name: nick,
  rating: 1500,
  games: 5,
  won: 2,
  lost: 3,
  ready: false,
  decided: true,
  pausesLeft: 3,
  awayLeftMs: 60_000,
  ...change,
});

export function rankedSession(
  change: Partial<RankedSession> = {},
  room: Partial<RankedRoomView> = {},
): RankedSession {
  const players = room.players ?? [rankedPlayer('Ania'), rankedPlayer('Bjorn')];
  return {
    ...new RelayState('Ania').ranked,
    room: {
      phase: 'playing',
      choice: { kind: 'map', mapId: 'wyspa' },
      rulesRevision: 0,
      mapId: 'wyspa',
      mapPool: ['wyspa'],
      speeds: [3],
      nationPool: [1, 2],
      vetoes: 1,
      endsInMs: null,
      stakes: { 'account-Ania': { win: 14, loss: 16 }, 'account-Bjorn': { win: 16, loss: 13 } },
      setback: null,
      ...room,
      players,
    },
    self: players.find((player) => player.nick === 'Ania') ?? null,
    opponent: players.find((player) => player.nick === 'Bjorn') ?? null,
    reveal: {
      matchId: 'm1',
      mapId: 'wyspa',
      players: [
        { nick: 'Ania', seat: 0, nation: 1 },
        { nick: 'Bjorn', seat: 1, nation: 2 },
      ],
    },
    ...change,
  };
}
