import { describe, expect, it } from 'vitest';
import { ComputerSeat } from '../../src/map-format/computer.js';
import { MAX_SCHEDULE_SECONDS } from '../../src/map-format/module-limits.js';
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
    const unfilled = { weight: 1, condition: null, area: null, min: 0 };
    const creatures = { kind: 'createCreatures', weight: 1, condition: 5, tribe: 'frank', job: 'soldier' };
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

  it('lists its switched-off parts in their table order, and sets no cap by leaving the limit out', () => {
    expect(ComputerSeat.parse(seat).disabledModules).toEqual(['guideBuild', 'roadBuild']);
    expect(accepts({ disabledModules: ['houseUpgrade'] })).toBe(false);
    expect(accepts({ maxUnitLimit: 1 })).toBe(true);
    expect(accepts({ maxUnitLimit: 0 })).toBe(false);
  });

  it('reads the default unit limit written out', () => {
    expect(accepts({ unitLimit: 0 })).toBe(true);
    expect(accepts({ unitLimit: 80 })).toBe(true);
  });

  it('weighs a task from 1, marks an inactive one, and sets no cap by leaving the cap out', () => {
    const defend = { kind: 'defend', condition: 'always', area: 'a1', min: 0 };
    const task = (fields: object) => accepts({ tasks: [{ ...defend, ...fields }] });
    expect(task({ weight: 1, max: 1 })).toBe(true);
    expect(task({ weight: 0 })).toBe(false);
    expect(task({ weight: 1, max: 0 })).toBe(false);
    expect(task({ inactive: true, weight: 1 })).toBe(true);
    expect(task({ inactive: false, weight: 1 })).toBe(false);
  });

  it('counts times in whole seconds up to a hundred hours, and names a signal by its id', () => {
    const timer = (seconds: number) => accepts({ conditions: [{ slot: 1, kind: 'onTime', seconds }] });
    expect(timer(MAX_SCHEDULE_SECONDS)).toBe(true);
    expect(timer(MAX_SCHEDULE_SECONDS + 1)).toBe(false);
    expect(timer(1.5)).toBe(false);
    const external = (fields: object) =>
      accepts({ conditions: [{ kind: 'onExternal', raised: false, ...fields }] });
    expect(external({ signal: 'sg3' })).toBe(true);
    expect(external({ signal: 'sg3', slot: 3 })).toBe(false);
    expect(external({ signal: null })).toBe(false);
  });
});
