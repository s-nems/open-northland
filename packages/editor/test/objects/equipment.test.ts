import { EQUIP_MISC_PLACES } from '@open-northland/data';
import type { ScriptDocument, UnitId } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { setEquipment, sharedAt } from '../../src/objects/equipment.js';
import { setJob } from '../../src/objects/owned.js';
import { PEOPLE } from '../fixtures/people.js';
import { oneSeatScript, scriptWithUnits } from '../fixtures/players.js';

type Unit = ScriptDocument['units'][number];

const SOLDIER: Unit = {
  id: 'u1',
  kind: 'person',
  hx: 4,
  hy: 4,
  seat: 0,
  profession: 'soldier',
};
const WOMAN = { profession: 'civilian', sex: 'female' } as const;
const ONE: ReadonlySet<UnitId> = new Set(['u1']);
const BOTH: ReadonlySet<UnitId> = new Set(['u1', 'u2']);
const personOf = (script: ScriptDocument) => {
  const [unit] = script.units;
  if (unit?.kind !== 'person') throw new Error('no person');
  return unit;
};

describe('setEquipment', () => {
  it('fills and empties a slot, and leaves the field out once it holds nothing', () => {
    const script = scriptWithUnits([SOLDIER]);
    const armed = setEquipment(script, ONE, 'armor', 'armor_chain');
    expect(personOf(armed).equipment).toEqual({ armor: 'armor_chain' });
    expect(setEquipment(armed, ONE, 'armor', 'armor_chain')).toBe(armed);
    expect(personOf(setEquipment(armed, ONE, 'armor', null))).toEqual(SOLDIER);
  });

  it('closes up the carried places, fills the first free one, and takes no more than a person carries', () => {
    let script = scriptWithUnits([SOLDIER]);
    script = setEquipment(script, ONE, 2, 'mead');
    script = setEquipment(script, ONE, 1, 'amulet_strength');
    expect(personOf(script).equipment?.misc).toEqual(['mead', 'amulet_strength']);
    expect(personOf(setEquipment(script, ONE, 0, null)).equipment?.misc).toEqual(['amulet_strength']);
    for (let place = 2; place < EQUIP_MISC_PLACES; place++) script = setEquipment(script, ONE, place, 'mead');
    expect(setEquipment(script, ONE, EQUIP_MISC_PLACES, 'mead')).toBe(script);
  });

  it('gives every selected person the good in one script and leaves the others as they were', () => {
    const second: Unit = { ...SOLDIER, id: 'u2', equipment: { armor: 'armor_leather', misc: ['mead'] } };
    const woman: Unit = { ...SOLDIER, id: 'u3', ...WOMAN };
    const script = scriptWithUnits([SOLDIER, second, woman]);
    const armed = setEquipment(script, BOTH, 'armor', 'armor_chain');
    expect(armed.units.map((unit) => (unit.kind === 'person' ? unit.equipment : null))).toEqual([
      { armor: 'armor_chain' },
      { armor: 'armor_chain', misc: ['mead'] },
      undefined,
    ]);
    // A carried good goes to the first free place of each, whatever it held before.
    const laden = setEquipment(armed, BOTH, 0, 'amulet_strength');
    expect(laden.units.map((unit) => (unit.kind === 'person' ? unit.equipment?.misc : null))).toEqual([
      ['amulet_strength'],
      ['amulet_strength'],
      undefined,
    ]);
    expect(setEquipment(armed, BOTH, 'armor', 'armor_chain')).toBe(armed);
  });

  it('says where people hold the same good, none alike, or goods that differ', () => {
    const chain = { armor: 'armor_chain', misc: ['mead'] };
    expect(sharedAt([chain, { ...chain }], 'armor')).toEqual({ kind: 'same', good: 'armor_chain' });
    expect(sharedAt([undefined, {}], 'boots')).toEqual({ kind: 'same', good: null });
    expect(sharedAt([chain, undefined], 'armor')).toEqual({ kind: 'mixed' });
    expect(sharedAt([chain, { misc: ['mead', 'mead'] }], 0)).toEqual({ kind: 'same', good: 'mead' });
    expect(sharedAt([chain, { misc: ['mead', 'mead'] }], 1)).toEqual({ kind: 'mixed' });
  });

  it('takes off with a change of trade the goods the new trade may not hold', () => {
    const geared = oneSeatScript([{ ...SOLDIER, equipment: { armor: 'armor_chain', misc: ['mead'] } }]);
    const civilian = (_job: string, good: string) => good !== 'armor_chain';
    const rules = (holds: (job: string, good: string) => boolean) => ({
      holds,
      takesBody: () => true,
      people: PEOPLE,
    });
    expect(personOf(setJob(geared, 'u1', 'carrier', rules(civilian))).equipment).toEqual({ misc: ['mead'] });
    expect(
      personOf(
        setJob(
          geared,
          'u1',
          'woman',
          rules(() => false),
        ),
      ),
    ).toEqual({ ...SOLDIER, ...WOMAN });
  });
});
