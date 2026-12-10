import { groundTable } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  beginScatter,
  freeNodes,
  type GroupItem,
  groupItemAt,
  groupSowing,
  type LandscapeGroup,
  type LandscapeGroupRow,
  type LandscapeKind,
  landscapeGroups,
  type ScatterOptions,
} from '../../src/objects/index.js';
import { openGround, uniformGround } from '../support/ground.js';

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
  grows: section === 'plants',
  chest: false,
  highest,
  states: highest,
});
const KINDS = new Map(
  [
    kind('fir 01', ['plants', 'trees'], 3),
    kind('fir 02', ['plants', 'trees'], 3),
    kind('beech 01', ['plants', 'trees'], 3),
    kind('mushroom 01', ['plants', 'mushrooms'], 1),
    kind('mushroom 02', ['plants', 'mushrooms'], 1),
    kind('mushroom 03', ['plants', 'mushrooms'], 1),
    kind('stones 01 khaki', ['rocks', 'stone'], 4),
    kind('debris stones 01', ['ruins', null], 1),
  ].map((each) => [each.name, each]),
);
const row = (name: string, items: readonly [string, number, number][]): LandscapeGroupRow => ({
  name,
  items: items.map(([graphic, level, weight]) => ({ graphic, level, weight })),
});
const items = (group: LandscapeGroup | undefined) =>
  group?.items.map(({ kind, level, weight }) => `${kind.name}@${level}x${weight}`);

describe('landscapeGroups', () => {
  it('offers a group of more than one item, in the section and the part most of its draws fall in', () => {
    const groups = landscapeGroups(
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
          ['mushroom 01', 1, 1],
          ['mushroom 02', 1, 1],
          ['mushroom 03', 1, 1],
        ]),
        // A few rocks among many pebbles lie with the rubble.
        row('Pebbles', [
          ['stones 01 khaki', 2, 1],
          ['debris stones 01', 1, 5],
        ]),
      ],
      KINDS,
    );
    expect(groups.map(({ name, section, part }) => `${name}:${section}:${part}`)).toEqual([
      'Firs:plants:trees',
      'Forest:plants:trees',
      'Pebbles:ruins:null',
    ]);
    expect(items(groups[0])).toEqual(['fir 01@1x5', 'fir 01@3x30', 'stones 01 khaki@2x1']);
  });

  it('leaves out an item the content cannot place, and a group that keeps one item', () => {
    const groups = landscapeGroups(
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
    expect(groups.map(({ name }) => name)).toEqual(['Firs']);
    expect(items(groups[0])).toEqual(['fir 01@3x1', 'fir 02@2x1']);
  });

  it('offers groups of one name and section as one, an item listed twice drawn by both weights', () => {
    const groups = landscapeGroups(
      [
        row('Khaki stone', [
          ['stones 01 khaki', 1, 10],
          ['stones 01 khaki', 2, 10],
        ]),
        row('Khaki stone', [
          ['debris stones 01', 1, 1],
          ['debris stones 01', 1, 2],
        ]),
        row('Firs', [
          ['fir 01', 1, 1],
          ['fir 02', 1, 1],
        ]),
        row('Khaki stone', [
          ['stones 01 khaki', 2, 5],
          ['stones 01 khaki', 3, 10],
        ]),
      ],
      KINDS,
    );
    // The decor row lists one item twice, which leaves one item: that graphic alone.
    expect(groups.map(({ name, section }) => `${name}:${section}`)).toEqual([
      'Khaki stone:rocks',
      'Firs:plants',
    ]);
    expect(items(groups[0])).toEqual([
      'stones 01 khaki@1x10',
      'stones 01 khaki@2x15',
      'stones 01 khaki@3x10',
    ]);
  });

  it('leaves out a group that draws the very items of an earlier one, whatever its name and order', () => {
    const groups = landscapeGroups(
      [
        row('Firs', [
          ['fir 01', 1, 1],
          ['fir 02', 3, 3],
        ]),
        row('Group - forest Fir', [
          ['fir 02', 3, 3],
          ['fir 01', 1, 1],
        ]),
        row('fir 01', [
          ['fir 01', 1, 1],
          ['fir 02', 3, 4],
        ]),
      ],
      KINDS,
    );
    expect(groups.map(({ name }) => name)).toEqual(['Firs', 'fir 01']);
  });
});

const FIRS: LandscapeGroup = {
  name: 'Firs',
  section: 'plants',
  part: 'trees',
  items: [
    { kind: KINDS.get('fir 01') as LandscapeKind, level: 1, weight: 1 },
    { kind: KINDS.get('fir 02') as LandscapeKind, level: 3, weight: 3 },
  ],
};
const SAMPLES = 4000;
const TOLERANCE = 0.05;

describe('groupItemAt', () => {
  it('draws the same item for the same node and seed, and items by their weights across nodes', () => {
    const at = { hx: 7, hy: 4 };
    expect(groupItemAt(FIRS, 11, at)).toBe(groupItemAt(FIRS, 11, at));
    const drawn: (GroupItem | undefined)[] = [];
    for (let node = 0; node < SAMPLES; node++)
      drawn.push(groupItemAt(FIRS, 11, { hx: node % 64, hy: node >> 6 }));
    const heavy = drawn.filter((item) => item === FIRS.items[1]).length / SAMPLES;
    expect(Math.abs(heavy - 3 / 4)).toBeLessThan(TOLERANCE);
  });
});

describe('a stroke of a group', () => {
  it('sows only its items, each at its own level, its parts the sets `partOf` gathers', () => {
    const size = 16;
    const { model } = openGround(uniformGround(size, size, 'meadow green', 'meadow 01'));
    const grounds = groundTable({
      patterns: [{ editName: 'meadow 01', logicType: 2 }],
      triangleTypes: [{ type: 2, isWater: false, humanCanWalkOn: true }],
    });
    const sowing = groupSowing(FIRS, (name) => name);
    expect(sowing.parts.map((part) => part.weight)).toEqual([1, 3]);
    const options: ScatterOptions = {
      size: 15,
      density: 5,
      onlyWhereItGrows: false,
      mixedAges: true,
      parts: new Set([0, 1]),
      replace: false,
    };
    let state = 1;
    const random = () => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return state / 2_147_483_648;
    };
    const content = { grounds, kinds: KINDS, free: freeNodes(model.main, () => false), stands: () => true };
    const stroke = beginScatter(model.main, content, sowing, options, random);
    stroke.stamp({ hx: size, hy: size });
    const sown = stroke.end();
    expect(sown.length).toBeGreaterThan(0);
    const placed = new Set(
      sown.map((thing) => (thing.thing === 'landscape' ? `${thing.kind.name}@${thing.level}` : '')),
    );
    expect([...placed].sort()).toEqual(['fir 01@1', 'fir 02@3']);
  });
});
