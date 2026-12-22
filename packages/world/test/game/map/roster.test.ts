import { describe, expect, it } from 'vitest';
import { playerColour, playerNameMap, playerTribe } from '../../../src/game/map/roster.js';

/** `TRIBE_TYPE_HUMAN_*` codes the map roster carries. */
const FRANK = 2;
const SARACEN = 4;

describe('playerTribe', () => {
  it('reads each seat’s own roster tribe, so a non-viking seat stamps what it raises', () => {
    // `gringo_sub`'s shape: seat 0 is frank and starts with settlers of four tribes and no building,
    // so a building stamped viking would be unstaffable by every settler the seat owns.
    const script = {
      players: [
        { player: 0, type: 'human' as const, tribeId: FRANK, colorId: 4 },
        { player: 1, type: 'ai' as const, tribeId: SARACEN, colorId: 9 },
      ],
    };
    expect(playerTribe(script, 0)).toBe(FRANK);
    expect(playerTribe(script, 1)).toBe(SARACEN);
  });
});

describe('playerColour', () => {
  it('reads the seat’s authored colour, and its slot id off-roster', () => {
    const script = { players: [{ player: 0, type: 'human' as const, tribeId: FRANK, colorId: 4 }] };
    expect(playerColour(script, 0)).toBe(4);
    expect(playerColour(script, 5)).toBe(5);
    expect(playerColour(null, 2)).toBe(2);
  });
});

describe('playerNameMap', () => {
  it('reads a seat name in the given language, else in the one the map ships', () => {
    const nameOf = playerNameMap(
      {
        players: [
          {
            player: 0,
            type: 'human' as const,
            tribeId: 1,
            colorId: 0,
            name: { pol: 'Wikingowie z Grasslandu', eng: 'Vikings from Grassland' },
          },
          { player: 1, type: 'ai' as const, tribeId: 2, colorId: 1, name: { pol: 'Frankowie' } },
        ],
      },
      'eng',
    );
    expect(nameOf(0)).toBe('Vikings from Grassland');
    expect(nameOf(1)).toBe('Frankowie');
  });
});
