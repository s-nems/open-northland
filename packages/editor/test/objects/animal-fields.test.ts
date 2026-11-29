import { ANIMAL_FLAG } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  setAnimalFlag,
  setAnimalOwner,
  sharedAnimalFlag,
  sharedAnimalOwner,
} from '../../src/objects/animal-fields.js';
import { playersScript } from '../fixtures/players.js';

type Unit = ScriptDocument['units'][number];
type Animal = Extract<Unit, { readonly kind: 'animal' }>;

const BEAR: Animal = { id: 'u1', kind: 'animal', hx: 2, hy: 2, seat: 'wild', species: 'bears' };
const animals = (script: ScriptDocument) =>
  script.units.filter((unit): unit is Animal => unit.kind === 'animal');

describe('animal fields', () => {
  it('sets one flag on the selected animals, keeps their other flags, and drops an empty word', () => {
    const tame: Animal = { ...BEAR, id: 'u2', behaviour: ANIMAL_FLAG.TAKES_NO_DAMAGE };
    const script: ScriptDocument = { ...playersScript(), units: [BEAR, tame, { ...BEAR, id: 'u3' }] };
    const both = new Set(['u1', 'u2']) as ReadonlySet<Unit['id']>;
    const sterile = setAnimalFlag(script, both, ANIMAL_FLAG.NEVER_BREEDS, true);
    expect(animals(sterile).map((animal) => animal.behaviour)).toEqual([
      ANIMAL_FLAG.NEVER_BREEDS,
      ANIMAL_FLAG.NEVER_BREEDS | ANIMAL_FLAG.TAKES_NO_DAMAGE,
      undefined,
    ]);
    expect(sharedAnimalFlag(animals(sterile).slice(0, 2), ANIMAL_FLAG.NEVER_BREEDS)).toEqual({
      kind: 'same',
      value: true,
    });
    expect(sharedAnimalFlag(animals(sterile).slice(0, 2), ANIMAL_FLAG.TAKES_NO_DAMAGE)).toEqual({
      kind: 'mixed',
    });
    expect(setAnimalFlag(sterile, both, ANIMAL_FLAG.NEVER_BREEDS, true)).toBe(sterile);
    const back = setAnimalFlag(sterile, both, ANIMAL_FLAG.NEVER_BREEDS, false);
    expect(animals(back)[0]).toEqual(BEAR);
  });

  it('gives the selected animals to a player and back to the wild, leaving the others', () => {
    const script: ScriptDocument = { ...playersScript(), units: [BEAR, { ...BEAR, id: 'u2' }] };
    const first = new Set(['u1']) as ReadonlySet<Unit['id']>;
    const given = setAnimalOwner(script, first, 1);
    expect(animals(given).map((animal) => animal.seat)).toEqual([1, 'wild']);
    expect(sharedAnimalOwner(animals(given))).toEqual({ kind: 'mixed' });
    expect(setAnimalOwner(given, first, 1)).toBe(given);
    expect(animals(setAnimalOwner(given, first, 'wild'))[0]).toEqual(BEAR);
  });
});
