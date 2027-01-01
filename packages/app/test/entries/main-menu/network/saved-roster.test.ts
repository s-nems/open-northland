import { createSavedSessionMetadata, type GameSession, NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import type { RoomSeatSetup } from '@open-northland/net-protocol';
import { exportSaveGame } from '@open-northland/sim';
import { runDemoWorld } from '@open-northland/world/game/world/index';
import { describe, expect, it } from 'vitest';
import { restoreSavedSeats, savedRoster } from '../../../../src/entries/main-menu/network/saved-roster.js';

const descriptor: GameSession = {
  world: { kind: 'map', mapId: 'test' },
  seed: 7,
  localSeat: 0,
  speed: 2,
  rules: NO_RULE_OVERRIDES,
  seats: [
    { player: 0, mode: 'human', color: 3, tribe: 7 },
    { player: 1, mode: 'computer', color: 4 },
  ],
};
const authored: RoomSeatSetup[] = [
  {
    player: 0,
    mode: 'idle',
    claimable: true,
    offers: ['computer', 'idle', 'absent'],
    color: 0,
    authoredTribe: 1,
  },
  { player: 1, mode: 'idle', claimable: false, offers: ['idle'], color: 1, authoredTribe: 2 },
];
const metadata = createSavedSessionMetadata(descriptor, [
  { player: 0, nick: 'Ania' },
  { player: 1, nick: null },
]);
const save = exportSaveGame(runDemoWorld(7, 0), { mapId: 'test', session: metadata });

describe('saved multiplayer roster', () => {
  it('recovers colors, tribes and AI, leaving saved humans free for an explicit claim', () => {
    expect(restoreSavedSeats(save, authored)).toEqual([
      {
        player: 0,
        mode: 'idle',
        claimable: true,
        offers: ['computer', 'idle', 'absent'],
        color: 3,
        authoredTribe: 1,
        tribe: 7,
      },
      // The saved mode stays valid even where the map no longer offers it.
      {
        player: 1,
        mode: 'computer',
        claimable: false,
        offers: ['idle', 'computer'],
        color: 4,
        authoredTribe: 2,
      },
    ]);
    expect(savedRoster(save)?.roster[0]?.nick).toBe('Ania');
  });

  it('retains single-player reserved Map AI, Computer and Idle modes instead of resetting them to the map defaults', () => {
    const single = { ...save, header: { ...save.header, session: null } };
    const seats = [
      { player: 0, mode: 'idle' as const, color: 0 },
      { player: 1, mode: 'map-ai' as const, color: 1 },
      { player: 2, mode: 'computer' as const, color: 2 },
    ];
    const map = [
      ...authored.filter((seat) => seat.player === 0),
      { player: 1, color: 1, claimable: false, mode: 'map-ai' as const, offers: ['map-ai' as const] },
      {
        player: 2,
        mode: 'idle' as const,
        claimable: true,
        offers: ['computer' as const, 'idle' as const],
        color: 2,
      },
    ];
    const restored = restoreSavedSeats(single, map, seats);
    expect(restored.map((seat) => seat.mode)).toEqual(['idle', 'map-ai', 'computer']);
    expect(restored[2]?.offers).toContain('computer');
  });
  it('hands a vacated seat that may not idle to the computer only where the map starts it so', () => {
    const offers: RoomSeatSetup['offers'] = ['computer', 'absent'];
    const vacated = (mode: 'computer' | 'absent') =>
      restoreSavedSeats(
        save,
        authored.map((seat) => (seat.player === 0 ? { ...seat, mode, offers } : seat)),
      )[0];
    expect(vacated('computer')).toMatchObject({ mode: 'computer', offers: ['computer', 'absent'] });
    expect(vacated('absent')).toMatchObject({ mode: 'idle', offers: ['computer', 'absent', 'idle'] });
  });
  it('keeps a saved computer seat’s level, and hard where the save names none', () => {
    const levelled = authored.map((seat) => ({ ...seat, difficulty: 'medium' as const }));
    const withLevel = createSavedSessionMetadata(
      {
        ...descriptor,
        seats: [
          { player: 0, mode: 'computer', color: 3, difficulty: 'easy' },
          { player: 1, mode: 'computer', color: 4 },
        ],
      },
      [
        { player: 0, nick: null },
        { player: 1, nick: null },
      ],
    );
    const restored = restoreSavedSeats({ ...save, header: { ...save.header, session: withLevel } }, levelled);
    expect(restored.map((seat) => seat.difficulty)).toEqual(['easy', 'hard']);
  });
  it('rejects a saved descriptor naming a different map, seed or roster', () => {
    expect(() => savedRoster({ ...save, header: { ...save.header, mapId: 'other' } })).toThrow(/world/);
    expect(() => savedRoster({ ...save, header: { ...save.header, seed: 8 } })).toThrow(/world/);
    expect(() => restoreSavedSeats(save, authored.slice(0, 1))).toThrow(/roster/);
  });
});
