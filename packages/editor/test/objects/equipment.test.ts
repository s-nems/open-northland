import { EQUIP_MISC_PLACES } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { setEquipment } from '../../src/objects/equipment.js';
import { setJob } from '../../src/objects/owned.js';
import { playersScript } from '../fixtures/players.js';

type Unit = ScriptDocument['units'][number];

const SOLDIER: Unit = {
  id: 'u1',
  kind: 'person',
  hx: 4,
  hy: 4,
  seat: 0,
  tribe: 'viking',
  job: 'soldier_sword',
};
const scriptOf = (units: readonly Unit[]): ScriptDocument => ({ ...playersScript(), units: [...units] });
const personOf = (script: ScriptDocument) => {
  const [unit] = script.units;
  if (unit?.kind !== 'person') throw new Error('no person');
  return unit;
};

describe('setEquipment', () => {
  it('fills and empties a slot, and leaves the field out once it holds nothing', () => {
    const script = scriptOf([SOLDIER]);
    const armed = setEquipment(script, 'u1', 'armor', 'armor_chain');
    expect(personOf(armed).equipment).toEqual({ armor: 'armor_chain' });
    expect(setEquipment(armed, 'u1', 'armor', 'armor_chain')).toBe(armed);
    expect(personOf(setEquipment(armed, 'u1', 'armor', null))).toEqual(SOLDIER);
  });

  it('closes up the carried places, fills the first free one, and takes no more than a person carries', () => {
    let script = scriptOf([SOLDIER]);
    script = setEquipment(script, 'u1', 2, 'mead');
    script = setEquipment(script, 'u1', 1, 'amulet_strength');
    expect(personOf(script).equipment?.misc).toEqual(['mead', 'amulet_strength']);
    expect(personOf(setEquipment(script, 'u1', 0, null)).equipment?.misc).toEqual(['amulet_strength']);
    for (let place = 2; place < EQUIP_MISC_PLACES; place++)
      script = setEquipment(script, 'u1', place, 'mead');
    expect(setEquipment(script, 'u1', EQUIP_MISC_PLACES, 'mead')).toBe(script);
  });

  it('takes off with a change of trade the goods the new trade may not hold', () => {
    const geared = scriptOf([{ ...SOLDIER, equipment: { armor: 'armor_chain', misc: ['mead'] } }]);
    const civilian = (_job: string, good: string) => good !== 'armor_chain';
    expect(personOf(setJob(geared, 'u1', 'carrier', civilian)).equipment).toEqual({ misc: ['mead'] });
    expect(personOf(setJob(geared, 'u1', 'woman', () => false))).toEqual({ ...SOLDIER, job: 'woman' });
  });
});
