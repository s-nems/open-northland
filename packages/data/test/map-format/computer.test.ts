import { describe, expect, it } from 'vitest';
import { ComputerSeat } from '../../src/map-format/computer.js';
import { computerSeat } from './computer-seat.js';

const seat = computerSeat(3);
const accepts = (fields: object) => ComputerSeat.safeParse({ ...seat, ...fields }).success;

describe('computer seats', () => {
  it('combines one slot for not, two for either and one to ten otherwise', () => {
    const combining = (mode: string, slots: unknown[]) =>
      accepts({ conditions: [{ slot: 1, kind: 'onConditions', sticky: true, mode, slots }] });
    expect(combining('not', [2])).toBe(true);
    expect(combining('not', [2, 3])).toBe(false);
    expect(combining('either', [2])).toBe(false);
    expect(combining('all', [])).toBe(false);
    expect(combining('any', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 'never'])).toBe(false);
  });

  it('keeps an unfilled condition, combined slot or place as null', () => {
    const unfilled = { priority: 1, condition: null, area: null, min: 0, max: 0 };
    const creatures = { kind: 'createCreatures', priority: 1, condition: 5, tribe: 'frank', job: 'soldier' };
    expect(
      accepts({
        conditions: [{ slot: 1, kind: 'onConditions', sticky: true, mode: 'not', slots: [null] }],
        tasks: [
          { kind: 'defend', ...unfilled },
          { kind: 'attack', ...unfilled, rally: null, stance: 'attack' },
          { ...creatures, point: null, count: 4, once: true },
        ],
        defaultPosition: null,
      }),
    ).toBe(true);
    expect(accepts({ tasks: [{ ...creatures, count: 4, once: true }] })).toBe(false);
  });

  it('lists its disabled modules in their table order, and sets no cap by leaving the limit out', () => {
    expect(ComputerSeat.parse(seat).disabledModules).toEqual(['guideBuild', 'roadBuild']);
    expect(accepts({ maxUnitLimit: 1 })).toBe(true);
    expect(accepts({ maxUnitLimit: 0 })).toBe(false);
  });

  it("names the game's default unit limit of 80 by leaving the limit out", () => {
    expect(accepts({ unitLimit: 79 })).toBe(true);
    expect(accepts({ unitLimit: 0 })).toBe(true);
    expect(accepts({ unitLimit: 80 })).toBe(false);
  });
});
