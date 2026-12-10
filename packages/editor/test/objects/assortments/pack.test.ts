import { groundTable } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  type Assortment,
  beginScatter,
  freeNodes,
  type LandscapeGroupRow,
  type LandscapeKind,
  type LandscapeSowing,
  listedLevels,
  packAssortments,
  type ScatterOptions,
} from '../../../src/objects/index.js';
import { openGround, uniformGround } from '../../support/ground.js';

const kind = (
  name: string,
  [section, part]: readonly [LandscapeKind['section'], LandscapeKind['part']],
  highest: number,
): LandscapeKind => ({
  name,
  section,
  part,
  ground: { anywhere: false, land: true, water: false },
  ownable: false,
  grows: section === 'plants' && highest > 1,
  chest: false,
  highest,
  states: highest,
});
const KINDS = new Map(
  [
    kind('fir 01', ['plants', 'trees'], 3),
    kind('fir 02', ['plants', 'trees'], 3),
    kind('fir snow 01', ['plants', 'trees'], 3),
    kind('beech 01', ['plants', 'trees'], 3),
    kind('mushroom red 01', ['plants', 'mushrooms'], 1),
    kind('mushroom grey 01', ['plants', 'mushrooms'], 1),
    kind('mushroom green 01', ['plants', 'mushrooms'], 1),
    kind('grass 01', ['plants', 'meadow'], 1),
    kind('stones 01 khaki', ['rocks', 'stone'], 4),
    kind('debris stones 01', ['ruins', null], 1),
    kind('wood pile 01', ['goods', null], 5),
  ].map((each) => [each.name, each]),
);
const row = (name: string, items: readonly [string, number, number][]): LandscapeGroupRow => ({
  name,
  items: items.map(([graphic, level, weight]) => ({ graphic, level, weight })),
});
const sowingOf = (set: Assortment | undefined): LandscapeSowing => {
  if (set?.sowing.sows !== 'landscape') throw new Error('a pack set sows landscape');
  return set.sowing;
};
/** Each part's draws as `graphic@level x weight`, and the ages a growing graphic's draw names. */
const draws = (set: Assortment | undefined) =>
  sowingOf(set).parts.map((part) =>
    (part.draws ?? []).map(
      ({ name, level, weight, ages }) =>
        `${name}@${level}x${weight}${ages === undefined ? '' : ` ages ${ages.map((age) => `${age.level}x${age.weight}`).join(' ')}`}`,
    ),
  );
const named = (sets: readonly Assortment[]) =>
  sets.map((set) => (set.source === 'pack' ? `${set.name}:${set.section}:${set.part}` : set.id));

describe('packAssortments', () => {
  it('offers a row of more than one graphic, in the section and the part most of its draws fall in', () => {
    const sets = packAssortments(
      [
        row('Firs', [
          ['fir 01', 1, 5],
          ['fir 01', 3, 30],
          ['stones 01 khaki', 2, 1],
        ]),
        row('Lone beech', [['beech 01', 3, 1]]),
        // More mushrooms than firs, but the firs are drawn far more often: a forest.
        row('Forest', [
          ['fir 01', 3, 10],
          ['fir 02', 3, 10],
          ['mushroom red 01', 1, 1],
          ['mushroom grey 01', 1, 1],
          ['mushroom green 01', 1, 1],
        ]),
        // A few rocks among many pebbles lie with the rubble.
        row('Pebbles', [
          ['stones 01 khaki', 2, 1],
          ['debris stones 01', 1, 5],
        ]),
      ],
      KINDS,
    );
    expect(named(sets)).toEqual(['Firs:plants:trees', 'Forest:plants:trees', 'Pebbles:ruins:null']);
  });

  it('leaves out an item the content cannot place, and a row that keeps one graphic', () => {
    const sets = packAssortments(
      [
        row('Firs', [
          ['fir 01', 3, 1],
          ['fir 02', 4, 1],
          ['missing 01', 1, 1],
          ['fir 02', 2, 1],
        ]),
        row('Shrunk', [
          ['beech 01', 1, 1],
          ['missing 02', 1, 1],
        ]),
      ],
      KINDS,
    );
    expect(named(sets)).toEqual(['Firs:plants:trees']);
    expect(draws(sets[0])).toEqual([['fir 01@3x1', 'fir 02@3x1']]);
  });

  it('offers rows of one name and section as one, a graphic listed twice drawn by both weights', () => {
    const sets = packAssortments(
      [
        row('Khaki stone', [
          ['stones 01 khaki', 1, 10],
          ['debris stones 01', 1, 1],
        ]),
        row('Firs', [
          ['fir 01', 1, 1],
          ['fir 02', 1, 1],
        ]),
        row('Khaki stone', [
          ['stones 01 khaki', 1, 5],
          ['stones 01 khaki', 3, 10],
        ]),
      ],
      KINDS,
    );
    expect(named(sets)).toEqual(['Khaki stone:rocks:stone', 'Firs:plants:trees']);
    expect(draws(sets[0])).toEqual([
      ['stones 01 khaki@1x15', 'stones 01 khaki@3x10'],
      ['debris stones 01@1x1'],
    ]);
  });

  it('leaves out a set that places the very graphics of an earlier one, whatever its levels and name', () => {
    const sets = packAssortments(
      [
        row('Firs', [
          ['fir 01', 1, 1],
          ['fir 02', 3, 3],
        ]),
        row('Group - forest Fir', [
          ['fir 02', 2, 3],
          ['fir 01', 1, 5],
        ]),
        row('Some firs', [
          ['fir 01', 1, 1],
          ['fir 02', 3, 4],
          ['beech 01', 3, 1],
        ]),
      ],
      KINDS,
    );
    expect(named(sets)).toEqual(['Firs:plants:trees', 'Some firs:plants:trees']);
  });

  it('stands a growing graphic full grown, its listed levels the ages „Różny wiek” draws', () => {
    const [firs] = packAssortments(
      [
        row('Firs', [
          ['fir 01', 1, 5],
          ['fir 01', 3, 30],
          ['fir 02', 3, 10],
          ['stones 01 khaki', 2, 1],
        ]),
      ],
      KINDS,
    );
    expect(draws(firs)).toEqual([['fir 01@3x35 ages 1x5 3x30', 'fir 02@3x10'], ['stones 01 khaki@2x1']]);
  });

  it('grows a family on snow as its snowy kind where its family does not grow there', () => {
    const [firs] = packAssortments(
      [
        row('Firs', [
          ['fir 01', 3, 1],
          ['fir 02', 3, 1],
        ]),
      ],
      KINDS,
    );
    expect(sowingOf(firs).parts[0]?.kinds).toEqual({ meadow: ['fir 01', 'fir 02'], snow: ['fir snow 01'] });
  });

  it('gathers the families of another place than its own as one part of that place', () => {
    const [forest] = packAssortments(
      [
        row('Forest', [
          ['fir 01', 3, 10],
          ['beech 01', 3, 5],
          ['mushroom red 01', 1, 1],
          ['mushroom grey 01', 1, 1],
          ['grass 01', 1, 2],
        ]),
      ],
      KINDS,
    );
    const { parts } = sowingOf(forest);
    expect(parts.map((part) => [part.weight, part.place ?? null])).toEqual([
      [10, null],
      [5, null],
      [2, 'mushrooms'],
      [2, null],
    ]);
    // The trees lead, as dense as the pack's maps hold trees whatever stands between them.
    expect(sowingOf(forest).share).toBeCloseTo((0.2 * 19) / 15);
  });
});

describe('listedLevels', () => {
  it('reads a row of one graphic at several levels as that graphic’s levels, its rows together', () => {
    const levels = listedLevels(
      [
        row('Wood', [
          ['wood pile 01', 1, 2],
          ['wood pile 01', 3, 2],
        ]),
        row('wood pile 01', [
          ['wood pile 01', 3, 1],
          ['wood pile 01', 5, 1],
        ]),
        row('Firs', [
          ['fir 01', 1, 1],
          ['fir 02', 3, 1],
        ]),
        row('Lone beech', [['beech 01', 3, 1]]),
      ],
      KINDS,
    );
    expect([...levels]).toEqual([
      [
        'wood pile 01',
        [
          { level: 1, weight: 2 },
          { level: 3, weight: 3 },
          { level: 5, weight: 1 },
        ],
      ],
    ]);
  });
});

describe('a stroke of a pack set', () => {
  it('sows only its graphics, each at its own level', () => {
    const size = 16;
    const { model } = openGround(uniformGround(size, size, 'meadow green', 'meadow 01'));
    const grounds = groundTable({
      patterns: [{ editName: 'meadow 01', logicType: 2 }],
      triangleTypes: [{ type: 2, isWater: false, humanCanWalkOn: true }],
    });
    const [set] = packAssortments(
      [
        row('Firs and rocks', [
          ['fir 01', 3, 1],
          ['stones 01 khaki', 2, 3],
        ]),
      ],
      KINDS,
    );
    const options: ScatterOptions = {
      size: 15,
      density: 5,
      onlyWhereItGrows: false,
      mixedAges: false,
      parts: new Set([0, 1]),
      replace: false,
    };
    let state = 1;
    const random = () => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return state / 2_147_483_648;
    };
    const content = { grounds, kinds: KINDS, free: freeNodes(model.main, () => false), stands: () => true };
    const stroke = beginScatter(model.main, content, sowingOf(set), options, random);
    stroke.stamp({ hx: size, hy: size });
    const sown = stroke.end();
    expect(sown.length).toBeGreaterThan(0);
    const placed = new Set(
      sown.map((thing) => (thing.thing === 'landscape' ? `${thing.kind.name}@${thing.level}` : '')),
    );
    expect([...placed].sort()).toEqual(['fir 01@3', 'stones 01 khaki@2']);
  });
});
