import { describe, expect, it } from 'vitest';
import { encodeLane } from '../../../src/map-format/lanes.js';
import {
  PLACED_HITPOINTS_MAX,
  PLACED_SCALE_FULL_PCT,
  PLACED_SCALE_MAX_PCT,
  PLACED_SCALE_MIN_PCT,
} from '../../../src/schema/actors/body.js';
import { EQUIP_MISC_PLACES } from '../../../src/schema/actors/equipment.js';
import {
  draft,
  meta,
  originalMeta,
  PERSON,
  refusalsOf,
  rule,
  script,
  scriptWithRules,
  subMap,
  terrain,
} from './fixture.js';

describe('shape stage', () => {
  it('refuses a field its schema does not take, at the field', () => {
    expect(refusalsOf(draft({ script: script({ typeIds: [] }) }))).toEqual(['shape.invalid @ script']);
    const tooTall = script({ units: [{ id: 'u1', kind: 'signpost', hx: 1, hy: 1, seat: 16 }] });
    expect(refusalsOf(draft({ script: tooTall }))).toEqual(['shape.invalid @ script units.0.seat']);
  });

  it("refuses a person's equipment that holds nothing or more carried goods than a person carries", () => {
    const holding = (equipment: object) => draft({ script: script({ units: [{ ...PERSON, equipment }] }) });
    expect(refusalsOf(holding({}))).toEqual(['shape.invalid @ script units.0.equipment']);
    expect(refusalsOf(holding({ misc: new Array(EQUIP_MISC_PLACES + 1).fill('mead') }))).toEqual([
      'shape.listTooLong @ script units.0.equipment.misc',
    ]);
  });

  it("refuses a person's hit points or size past their bounds, a fraction, and full size written out", () => {
    const person = (body: object) => draft({ script: script({ units: [{ ...PERSON, ...body }] }) });
    expect(refusalsOf(person({ hitpoints: 9999, scalePct: PLACED_SCALE_MAX_PCT }))).toEqual([]);
    for (const body of [
      { hitpoints: 0 },
      { hitpoints: PLACED_HITPOINTS_MAX + 1 },
      { hitpoints: 2.5 },
      { scalePct: PLACED_SCALE_MIN_PCT - 1 },
      { scalePct: PLACED_SCALE_MAX_PCT + 1 },
      { scalePct: 120.5 },
      { scalePct: PLACED_SCALE_FULL_PCT },
    ]) {
      const [field] = Object.keys(body);
      expect(refusalsOf(person(body))).toEqual([`shape.invalid @ script units.0.${field}`]);
    }
  });

  it("refuses on a converted original what only the editor writes: a person's gear and body, a result of ours", () => {
    const original = originalMeta('maps/dolina');
    const equipped = script({
      units: [{ ...PERSON, equipment: { boots: 'shoes' }, hitpoints: 9999, scalePct: PLACED_SCALE_MAX_PCT }],
    });
    expect(refusalsOf(draft({ meta: original, script: equipped }))).toEqual([
      'shape.editorOnly @ script units.0.equipment',
      'shape.editorOnly @ script units.0.hitpoints',
      'shape.editorOnly @ script units.0.scalePct',
    ]);
    const actions = [
      { op: 'EquipHumans', people: 'untagged', good: 'mead' },
      { op: 'raw', tokens: ['EquipHumans', '1', 'mead'] },
      { op: 'raw', tokens: ['None'] },
    ];
    const equipping = scriptWithRules([rule('r1', [], actions)]);
    expect(refusalsOf(draft({ meta: original, script: equipping }))).toEqual([
      'shape.editorOnly @ script folders.0.rules.0.actions.0',
      'shape.editorOnly @ script folders.0.rules.0.actions.1',
    ]);
    // A sub-map of an original is checked as its main map is.
    const listed = { ...original, subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }] };
    const subMaps = {
      s1: subMap('s1', { script: script({ units: [{ ...PERSON, equipment: { misc: ['mead'] } }] }, 's1') }),
    };
    expect(refusalsOf(draft({ meta: listed, subMaps }))).toEqual([
      'shape.editorOnly @ s1/script units.0.equipment',
    ]);
    // A map made in the editor holds both.
    expect(refusalsOf(draft({ script: equipped }))).toEqual([]);
    expect(refusalsOf(draft({ script: equipping }))).toEqual([]);
  });

  it('refuses a lane of the wrong length or with a value past its bound, naming the lane', () => {
    expect(refusalsOf(draft({ terrain: terrain({ elevation: encodeLane([0, 0, 0]) }) }))).toEqual([
      'shape.lane @ terrain elevation',
    ]);
    const ground = { patterns: ['meadow 01'], a: encodeLane([0, 0, 0, 1]), b: encodeLane([0, 0, 0, 0]) };
    expect(refusalsOf(draft({ terrain: terrain({ ground }) }))).toEqual(['shape.lane @ terrain ground.a']);
    const fish = [{ hx: 0, hy: 4, count: 5 }];
    expect(refusalsOf(draft({ terrain: terrain({ fish }) }))).toEqual(['shape.lane @ terrain fish']);
  });

  it("checks a sub-map's documents as it checks the main map's", () => {
    const listed = meta({ subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }] });
    const subMaps = { s1: subMap('s1', { terrain: terrain({ height: 0 }, 's1') }) };
    expect(refusalsOf(draft({ meta: listed, subMaps }))).toEqual(['shape.invalid @ s1/terrain height']);
  });
});
