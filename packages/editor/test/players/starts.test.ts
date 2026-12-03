import { describe, expect, it } from 'vitest';
import { seatHoldings } from '../../src/players/starts.js';
import { playersScript } from '../fixtures/players.js';

describe('seatHoldings', () => {
  it('counts what each seat owns; the wild own for no seat', () => {
    const { units } = playersScript({
      units: [
        { id: 'u1', kind: 'person', hx: 1, hy: 1, seat: 0, tribe: 'viking', job: 'carrier' },
        { id: 'u2', kind: 'building', hx: 4, hy: 4, seat: 0, houseType: 'hq', set: 'viking' },
        { id: 'u3', kind: 'building', hx: 8, hy: 8, seat: 0, houseType: 'hq', set: 'viking' },
        { id: 'u4', kind: 'signpost', hx: 2, hy: 6, seat: 1 },
        { id: 'u5', kind: 'animal', hx: 3, hy: 3, seat: 'wild', species: 'wolves' },
      ],
    });
    const holdings = seatHoldings(units);
    expect([...holdings].map(([seat, held]) => [seat, held.units])).toEqual([
      [0, 3],
      [1, 1],
    ]);
  });
});
