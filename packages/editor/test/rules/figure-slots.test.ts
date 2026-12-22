import { RESULT_FIELDS } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { type LinePeople, ofOwnSeat } from '../../src/rules/figure-slots.js';
import { PEOPLE } from '../fixtures/people.js';

/** Seat 0 plays the vikings and seat 1 the franks. */
const NAMES: LinePeople = { seatTribe: (seat) => ['viking', 'frank'][seat], people: PEOPLE };
const SPAWN = RESULT_FIELDS.spawnPeople;
const CART = RESULT_FIELDS.spawnVehicle;

describe('a line whose people follow its seat', () => {
  it('leaves out a people that is the seat’s own, on a figure and on a vehicle, and keeps a hero’s', () => {
    const own = { seat: 1, figure: { tribe: 'frank', profession: 'smith' } };
    expect(ofOwnSeat(own, SPAWN, NAMES)).toEqual({ seat: 1, figure: { profession: 'smith' } });
    const other = { seat: 0, figure: { tribe: 'frank', profession: 'smith' } };
    expect(ofOwnSeat(other, SPAWN, NAMES)).toBe(other);
    const hero = { seat: 1, figure: { tribe: 'frank', profession: 'hero', hero: 'bjarni' } };
    expect(ofOwnSeat(hero, SPAWN, NAMES)).toBe(hero);
    expect(ofOwnSeat({ seat: 1, tribe: 'frank', vehicleType: 'cart' }, CART, NAMES)).toEqual({
      seat: 1,
      vehicleType: 'cart',
    });
  });
});
