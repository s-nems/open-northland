import { describe, expect, it } from 'vitest';
import { encodeLane } from '../../../src/map-format/lanes.js';
import { draft, meta, refusalsOf, script, subMap, terrain } from './fixture.js';

describe('shape stage', () => {
  it('refuses a field its schema does not take, at the field', () => {
    expect(refusalsOf(draft({ script: script({ typeIds: [] }) }))).toEqual(['shape.invalid @ script']);
    const tooTall = script({ units: [{ id: 'u1', kind: 'signpost', hx: 1, hy: 1, seat: 16 }] });
    expect(refusalsOf(draft({ script: tooTall }))).toEqual(['shape.invalid @ script units.0.seat']);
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
