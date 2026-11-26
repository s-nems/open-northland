import { describe, expect, it } from 'vitest';
import { seatHoldings } from '../../src/players/starts.js';
import { playersScript } from '../fixtures/players.js';

const isHeadquarters = (house: string) => house === 'hq';

describe('seatHoldings', () => {
  it('a seat starts at its first headquarters, else its first unit; the wild own for no seat', () => {
    const { units } = playersScript({
      units: [
        { id: 'u1', kind: 'person', hx: 1, hy: 1, seat: 0, tribe: 'viking', job: 'carrier' },
        { id: 'u2', kind: 'building', hx: 4, hy: 4, seat: 0, house: 'hq', level: 0 },
        { id: 'u3', kind: 'building', hx: 8, hy: 8, seat: 0, house: 'hq', level: 0 },
        { id: 'u4', kind: 'signpost', hx: 2, hy: 6, seat: 1 },
        { id: 'u5', kind: 'person', hx: 3, hy: 3, seat: 'wild', tribe: 'viking', job: 'carrier' },
      ],
    });
    const holdings = seatHoldings(units, isHeadquarters);
    expect([...holdings].map(([seat, held]) => [seat, held.units, held.start.id])).toEqual([
      [0, 3, 'u2'],
      [1, 1, 'u4'],
    ]);
  });
});
