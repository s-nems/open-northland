import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  setAnimalOwner,
  setAnimalTrait,
  sharedAnimalOwner,
  sharedAnimalTrait,
} from '../../src/objects/animal-fields.js';
import { playersScript } from '../fixtures/players.js';

type Unit = ScriptDocument['units'][number];
type Animal = Extract<Unit, { readonly kind: 'animal' }>;

const BEAR: Animal = { id: 'u1', kind: 'animal', hx: 2, hy: 2, seat: 'wild', species: 'bears' };
const animals = (script: ScriptDocument) =>
  script.units.filter((unit): unit is Animal => unit.kind === 'animal');

describe('animal fields', () => {
  it('gives one trait to the selected animals, keeps their other traits, and drops an empty behavior', () => {
    const tame: Animal = { ...BEAR, id: 'u2', behavior: ['takesNoDamage'] };
    const script: ScriptDocument = { ...playersScript(), units: [BEAR, tame, { ...BEAR, id: 'u3' }] };
    const both = new Set(['u1', 'u2']) as ReadonlySet<Unit['id']>;
    const sterile = setAnimalTrait(script, both, 'neverBreeds', true);
    expect(animals(sterile).map((animal) => animal.behavior)).toEqual([
      ['neverBreeds'],
      ['neverBreeds', 'takesNoDamage'],
      undefined,
    ]);
    expect(sharedAnimalTrait(animals(sterile).slice(0, 2), 'neverBreeds')).toEqual({
      kind: 'same',
      value: true,
    });
    expect(sharedAnimalTrait(animals(sterile).slice(0, 2), 'takesNoDamage')).toEqual({ kind: 'mixed' });
    expect(setAnimalTrait(sterile, both, 'neverBreeds', true)).toBe(sterile);
    const back = setAnimalTrait(sterile, both, 'neverBreeds', false);
    expect(animals(back)[0]).toEqual(BEAR);
  });

  it('holds the place as a field of the animal, not a trait, and drops the field when off', () => {
    const script: ScriptDocument = { ...playersScript(), units: [BEAR, { ...BEAR, id: 'u2' }] };
    const first = new Set(['u1']) as ReadonlySet<Unit['id']>;
    const held = setAnimalTrait(script, first, 'holdsPlace', true);
    expect(animals(held).map((animal) => [animal.holdsPlace, animal.behavior])).toEqual([
      [true, undefined],
      [undefined, undefined],
    ]);
    expect(sharedAnimalTrait(animals(held), 'holdsPlace')).toEqual({ kind: 'mixed' });
    expect(animals(setAnimalTrait(held, first, 'holdsPlace', false))[0]).toEqual(BEAR);
    expect(animals(setAnimalOwner(held, first, 1))[0]).toEqual({ ...BEAR, seat: 1 });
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
