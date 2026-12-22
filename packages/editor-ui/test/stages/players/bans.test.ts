// @vitest-environment jsdom

import type { Ban } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { type Lift, lifts } from '../../../src/stages/players/bans.js';

const OWN = 'viking';
const lift = (fields: Pick<Lift, 'kind' | 'name'> & { readonly tribe?: string }): Lift => ({
  rule: 'r1',
  tribe: undefined,
  ...fields,
});

describe('a lift of a map ban', () => {
  it('lifts a ban of the same people, a ban or a figure without one being of the seat’s', () => {
    const own: Ban = { seat: 0, kind: 'houseType', houseType: 'bakery' };
    const other: Ban = { ...own, tribe: 'frank' };
    const named = lift({ kind: 'houseType', tribe: OWN, name: 'bakery' });
    expect([lifts(named, own, OWN), lifts(named, other, OWN)]).toEqual([true, false]);
    expect(lifts(lift({ kind: 'houseType', tribe: 'frank', name: 'bakery' }), other, OWN)).toBe(true);
    expect(lifts(lift({ kind: 'good', tribe: OWN, name: 'bakery' }), own, OWN)).toBe(false);

    const smith: Ban = { seat: 0, kind: 'profession', profession: 'smith' };
    const ofSeat = lift({ kind: 'profession', name: { profession: 'smith' } });
    expect([lifts(ofSeat, smith, OWN), lifts(ofSeat, { ...smith, tribe: 'frank' }, OWN)]).toEqual([
      true,
      false,
    ]);
  });

  it('lifts the soldier’s ban whatever class it names, and a civilian’s only of the same stage and sex', () => {
    const soldier: Ban = { seat: 0, kind: 'profession', profession: 'soldier' };
    const archer = lift({ kind: 'profession', name: { profession: 'soldier', weapon: 'bow_long' } });
    expect(lifts(archer, soldier, OWN)).toBe(true);
    const woman: Ban = { seat: 0, kind: 'profession', profession: 'civilian', sex: 'female' };
    const man = lift({ kind: 'profession', name: { profession: 'civilian' } });
    expect([lifts(man, woman, OWN), lifts(archer, woman, OWN)]).toEqual([false, false]);
    // A monster takes up no profession.
    expect(lifts(lift({ kind: 'profession', name: { species: 'werewolf' } }), soldier, OWN)).toBe(false);
  });
});
