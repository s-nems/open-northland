import { describe, expect, it } from 'vitest';
import { groundDraws } from '../../../src/objects/assortments/ground-draws.js';
import { GROUND_NAMES, type LandscapePart } from '../../../src/objects/assortments/sowing.js';
import type { LandscapeKind } from '../../../src/objects/index.js';

const plant = (name: string): LandscapeKind => ({
  name,
  section: 'plants',
  part: null,
  ground: { anywhere: false, land: true, water: false },
  ownable: false,
  grows: true,
  chest: false,
  highest: 3,
  states: 3,
});

/** Pines on meadow, their snowy kind on snow; an undergrowth of grass on meadow and ferns on any ground,
 *  three times as much grass. */
const PINES: LandscapePart = {
  weight: 2,
  kinds: { meadow: ['pine 01'], snow: ['snow pine 01'] },
  draws: [{ name: 'pine 01', level: 3, weight: 1 }],
};
const UNDERGROWTH: LandscapePart = {
  weight: 2,
  kinds: {
    ...Object.fromEntries(GROUND_NAMES.map((ground) => [ground, ['fern 01']])),
    meadow: ['grass 01', 'fern 01'],
  },
  draws: [
    { name: 'grass 01', level: 1, weight: 3 },
    { name: 'fern 01', level: 1, weight: 1 },
  ],
};
const KINDS = new Map(['pine 01', 'snow pine 01', 'grass 01', 'fern 01'].map((name) => [name, plant(name)]));
const placed = (draws: ReturnType<typeof groundDraws>, ground: (typeof GROUND_NAMES)[number]) =>
  draws.on(ground).map((draw) => [draw.kinds.map((kind) => kind.name), draw.weight]);

describe('what a set draws on each ground', () => {
  it('draws only what grows there, as thinly as it stands in the set, the snowy kind on snow', () => {
    const draws = groundDraws([PINES, UNDERGROWTH], KINDS, false);
    expect(placed(draws, 'meadow')).toEqual([
      [['pine 01'], 2],
      [['grass 01'], 1.5],
      [['fern 01'], 0.5],
    ]);
    expect(draws.share('meadow')).toBe(1);
    expect(placed(draws, 'snow')).toEqual([
      [['snow pine 01'], 2],
      [['fern 01'], 0.5],
    ]);
    expect(placed(draws, 'desert')).toEqual([[['fern 01'], 0.5]]);
    expect(draws.share('desert')).toBe(0.125);
  });

  it('sowing anywhere, draws every part at its weight on every ground', () => {
    const draws = groundDraws([PINES, UNDERGROWTH], KINDS, true);
    expect(placed(draws, 'desert')).toEqual([
      [['pine 01'], 2],
      [['grass 01'], 1.5],
      [['fern 01'], 0.5],
    ]);
    expect(draws.share('desert')).toBe(1);
    expect(placed(draws, 'snow')[0]).toEqual([['snow pine 01'], 2]);
  });
});
