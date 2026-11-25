import { describe, expect, it } from 'vitest';
import { encodeLane } from '../../src/map-format/lanes.js';
import { TerrainDocument } from '../../src/map-format/terrain.js';

const EMPTY = encodeLane([]);
const U16_INDEXES = 0x1_0000;
/** `record * 6 + pair + 1` stays within u16 up to this many records. */
const U16_TRANSITION_RECORDS = 10_922;

/** A 1 x 1 map with nothing on it. */
function blank() {
  return {
    header: { document: 'terrain', format: 1, map: 'magiczny_las' },
    width: 1,
    height: 1,
    materials: { names: ['meadow green'], cells: encodeLane([0]) },
    ground: { patterns: ['meadow 01'], a: encodeLane([0]), b: encodeLane([0]) },
    transitions: {
      records: [],
      a1: encodeLane([0]),
      b1: encodeLane([0]),
      a2: encodeLane([0]),
      b2: encodeLane([0]),
    },
    elevation: encodeLane([0]),
    shade: { cells: EMPTY, values: EMPTY },
    roughness: { nodes: EMPTY, values: EMPTY },
    roads: { nodes: EMPTY },
    objects: {
      types: [],
      nodes: EMPTY,
      type: EMPTY,
      level: EMPTY,
      owners: { nodes: EMPTY, seats: EMPTY },
    },
    fish: [],
    picks: { transitions: EMPTY },
  };
}

const names = (count: number) => Array.from({ length: count }, (_, index) => `name ${index}`);

describe('terrain document', () => {
  it('is strict: an unknown field refuses it at any depth', () => {
    expect(TerrainDocument.safeParse(blank()).success).toBe(true);
    expect(TerrainDocument.safeParse({ ...blank(), typeIds: EMPTY }).success).toBe(false);
    const objects = { ...blank().objects, continent: EMPTY };
    expect(TerrainDocument.safeParse({ ...blank(), objects }).success).toBe(false);
  });

  it('requires every set, an empty one as an empty lane, and lets only tints be left out', () => {
    const { roads: _roads, ...withoutRoads } = blank();
    expect(TerrainDocument.safeParse(withoutRoads).success).toBe(false);
    const { owners: _owners, ...unowned } = blank().objects;
    expect(TerrainDocument.safeParse({ ...blank(), objects: unowned }).success).toBe(false);
    expect(TerrainDocument.safeParse({ ...blank(), tints: encodeLane([3]) }).success).toBe(true);
  });

  it('holds each dictionary name once, and no more names than a u16 lane indexes', () => {
    const repeated = { ...blank().ground, patterns: ['meadow 01', 'snow 01', 'meadow 01'] };
    const issues = TerrainDocument.safeParse({ ...blank(), ground: repeated }).error?.issues;
    expect(issues?.map((issue) => [issue.path.join('.'), issue.message])).toEqual([
      ['ground.patterns.2', 'repeats the name "meadow 01"'],
    ]);
    const objects = (count: number) => ({ ...blank(), objects: { ...blank().objects, types: names(count) } });
    expect(TerrainDocument.safeParse(objects(U16_INDEXES)).success).toBe(true);
    expect(TerrainDocument.safeParse(objects(U16_INDEXES + 1)).success).toBe(false);
    const records = (count: number) => ({
      ...blank(),
      transitions: { ...blank().transitions, records: names(count) },
    });
    expect(TerrainDocument.safeParse(records(U16_TRANSITION_RECORDS)).success).toBe(true);
    expect(TerrainDocument.safeParse(records(U16_TRANSITION_RECORDS + 1)).success).toBe(false);
  });
});
