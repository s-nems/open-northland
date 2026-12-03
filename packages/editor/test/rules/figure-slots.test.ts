import { GOAL_FIELDS, RESULT_FIELDS } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  type LinePeople,
  ofOwnSeat,
  partSlots,
  shownSlot,
  shownValue,
  withShownSlots,
} from '../../src/rules/figure-slots.js';
import { PEOPLE } from '../fixtures/people.js';

/** Seat 0 plays the vikings and seat 1 the franks. */
const NAMES: LinePeople = { seatTribe: (seat) => ['viking', 'frank'][seat], people: PEOPLE };
const SPAWN = RESULT_FIELDS.spawnPeople;
const COUNT = GOAL_FIELDS.personCount;
const CART = RESULT_FIELDS.spawnVehicle;
const shown = (fields: typeof SPAWN, name: string, line: Readonly<Record<string, unknown>>) => {
  const slot = shownSlot(fields, name);
  if (slot === undefined) throw new Error(`the line shows no ${name}`);
  return shownValue(line, slot, NAMES);
};

describe('the slots a line shows beside its fields', () => {
  it('are the people and the job of a figure, the job of an identity, and a vehicle’s own people', () => {
    expect([partSlots(SPAWN), partSlots(COUNT), partSlots(CART)]).toEqual([['tribe', 'job'], ['job'], []]);
    expect([shownSlot(SPAWN, 'tribe')?.as, shownSlot(SPAWN, 'job')?.as]).toEqual([
      'figureTribe',
      'figureJob',
    ]);
    expect([shownSlot(COUNT, 'job')?.as, shownSlot(COUNT, 'tribe')]).toEqual(['identityJob', undefined]);
    expect(shownSlot(CART, 'tribe')?.as).toBe('ownTribe');
    // A people a line always names is a field of its own, as every other slot is.
    expect(shownSlot(RESULT_FIELDS.allowHouseType, 'tribe')).toBeUndefined();
    expect(shownSlot(SPAWN, 'point')).toBeUndefined();
  });

  it('read an unfilled figure as the seat’s people and no job, and a name the content lacks as itself', () => {
    expect([shown(SPAWN, 'tribe', { seat: 1, figure: null }), shown(SPAWN, 'job', { seat: 1 })]).toEqual([
      'frank',
      null,
    ]);
    expect(shown(SPAWN, 'tribe', { seat: null, figure: null })).toBeNull();
    const lost = { seat: 1, figure: { tribe: 'goth', profession: 'alchemist' } };
    expect([shown(SPAWN, 'tribe', lost), shown(SPAWN, 'job', lost)]).toEqual(['goth', 'alchemist']);
    expect(shown(SPAWN, 'job', { seat: 1, figure: { species: 'dragon' } })).toBe('dragon');
    expect(shown(COUNT, 'job', { identity: { profession: 'alchemist' } })).toBe('alchemist');
    expect(shown(CART, 'tribe', { seat: 1 })).toBe('frank');
  });
});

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

  it('takes no person for a pick that names nobody', () => {
    const line = { seat: 1, figure: { profession: 'smith' } };
    expect(withShownSlots(line, SPAWN, { job: 'alchemist' }, NAMES)).toBe(line);
    expect(withShownSlots(line, SPAWN, { tribe: 'wolves' }, NAMES)).toBe(line);
    const blank = { seat: 1, figure: null };
    expect(withShownSlots(blank, SPAWN, { tribe: 'frank' }, NAMES)).toBe(blank);
    const counted = { identity: { profession: 'smith' } };
    expect(withShownSlots(counted, COUNT, { job: 'alchemist' }, NAMES)).toBe(counted);
  });
});
