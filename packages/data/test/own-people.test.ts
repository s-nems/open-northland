import { describe, expect, it } from 'vitest';
import { figureMembership, onSeatPeople, storedTribe, tribeOnSeat } from '../src/own-people.js';

const AT = { id: 'u1', hx: 2, hy: 2, seat: 0 } as const;
const smith: { kind: 'person'; profession: string; tribe?: string } = {
  ...AT,
  kind: 'person',
  profession: 'smith',
};
const hero = { ...AT, kind: 'person', tribe: 'viking', profession: 'hero', hero: 'bjarni' } as const;

describe("a seat's own people", () => {
  it('is stored as no tribe, and a hero names his all the same', () => {
    expect(storedTribe('viking', 'viking')).toBeUndefined();
    expect(storedTribe('frank', 'viking')).toBe('frank');
    expect(storedTribe('viking', 'viking', true)).toBe('viking');
  });

  it("follows a change of the seat's tribe, and a tribe named that became the seat's is left out", () => {
    expect(tribeOnSeat(undefined, undefined, 'frank')).toBeUndefined();
    expect(tribeOnSeat('frank', undefined, 'frank')).toBeUndefined();
    expect(tribeOnSeat('saracen', undefined, 'frank')).toBe('saracen');
  });

  it("keeps the people a unit was of under another owner, named only where it is not the owner's", () => {
    expect(onSeatPeople(smith, 'viking', 'frank')).toEqual({ ...smith, tribe: 'viking' });
    expect(onSeatPeople(smith, 'viking', 'viking')).toBe(smith);
    expect(onSeatPeople({ ...smith, tribe: 'frank' }, 'viking', 'frank')).toEqual(smith);
    expect(onSeatPeople(hero, 'viking', 'viking')).toBe(hero);
    const cart: { kind: 'vehicle'; vehicleType: string; tribe?: string } = {
      ...AT,
      kind: 'vehicle',
      vehicleType: 'cart',
    };
    expect(onSeatPeople(cart, 'viking', 'frank')).toEqual({ ...cart, tribe: 'viking' });
  });

  it('makes a person of his seat when he names no people, and pins him to the one he is of otherwise', () => {
    expect(figureMembership(smith)).toBe('seat');
    expect(figureMembership({ ...smith, tribe: 'frank' })).toBe('pinned');
    expect(figureMembership({ ...hero, tribe: undefined })).toBe('pinned');
    expect(figureMembership({ species: 'werewolf' })).toBe('pinned');
    const nobody = { ...AT, kind: 'person', noPeople: true } as const;
    expect(figureMembership(nobody)).toBe('pinned');
  });

  it('leaves a monster and a man of no people as they are', () => {
    const monster = { species: 'werewolf' };
    expect(onSeatPeople(monster, 'viking', 'frank')).toBe(monster);
    const nobody = { ...AT, kind: 'person', noPeople: true } as const;
    expect(onSeatPeople(nobody, 'viking', 'frank')).toBe(nobody);
  });
});
