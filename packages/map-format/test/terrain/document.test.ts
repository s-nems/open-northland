import { describe, expect, it } from 'vitest';
import { TerrainDocument } from '../../src/terrain/document.js';
import { encodeIndexSet, encodeLane } from '../../src/terrain/lanes.js';
import { MAP_FORMAT_VERSION } from '../../src/version.js';

const EMPTY = encodeLane([]);
const NO_INDEXES = encodeIndexSet([]);
const U16_INDEXES = 0x1_0000;
/** `record * 6 + pair + 1` stays within u16 up to this many records. */
const U16_TRANSITION_RECORDS = 10_922;

/** A 1 x 1 map with nothing on it. */
function blank() {
  return {
    header: { document: 'terrain', format: MAP_FORMAT_VERSION, map: 'magiczny_las' },
    width: 1,
    height: 1,
    materials: { names: ['meadow green'], cells: encodeLane([0]) },
    ground: { names: ['meadow 01'], a: encodeLane([0]), b: encodeLane([0]) },
    transitions: {
      names: [],
      layers: [
        { a: encodeLane([0]), b: encodeLane([0]) },
        { a: encodeLane([0]), b: encodeLane([0]) },
      ],
    },
    elevation: encodeLane([0]),
    shade: { cells: NO_INDEXES, values: EMPTY },
    roughness: { nodes: NO_INDEXES, values: EMPTY },
    roads: { nodes: NO_INDEXES },
    objects: {
      names: [],
      nodes: NO_INDEXES,
      types: EMPTY,
      levels: EMPTY,
      owners: { nodes: NO_INDEXES, seats: EMPTY },
      chests: [],
    },
    fish: [],
    picks: { transitions: NO_INDEXES },
  };
}

/** A tint colour, the shipped maps' evening dusk. */
const DUSK = 0x675e57;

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
    const tints = { cells: encodeIndexSet([0]), values: encodeLane([DUSK]) };
    expect(TerrainDocument.safeParse({ ...blank(), tints }).success).toBe(true);
  });

  it('holds each dictionary name once, and no more names than a u16 lane indexes', () => {
    const repeated = { ...blank().ground, names: ['meadow 01', 'snow 01', 'meadow 01'] };
    const issues = TerrainDocument.safeParse({ ...blank(), ground: repeated }).error?.issues;
    expect(issues?.map((issue) => [issue.path.join('.'), issue.message])).toEqual([
      ['ground.names.2', 'repeats the name "meadow 01"'],
    ]);
    const objects = (count: number) => ({ ...blank(), objects: { ...blank().objects, names: names(count) } });
    expect(TerrainDocument.safeParse(objects(U16_INDEXES)).success).toBe(true);
    expect(TerrainDocument.safeParse(objects(U16_INDEXES + 1)).success).toBe(false);
    const records = (count: number) => ({
      ...blank(),
      transitions: { ...blank().transitions, names: names(count) },
    });
    expect(TerrainDocument.safeParse(records(U16_TRANSITION_RECORDS)).success).toBe(true);
    expect(TerrainDocument.safeParse(records(U16_TRANSITION_RECORDS + 1)).success).toBe(false);
  });

  it('says which lanes hold gap-coded sets: required there, refused on a lane of values', () => {
    const { roads: _roads, ...rest } = blank();
    expect(TerrainDocument.safeParse({ ...rest, roads: { nodes: EMPTY } }).success).toBe(false);
    expect(TerrainDocument.safeParse({ ...blank(), elevation: NO_INDEXES }).success).toBe(false);
    const levels = { ...blank().objects, levels: NO_INDEXES };
    expect(TerrainDocument.safeParse({ ...blank(), objects: levels }).success).toBe(false);
    expect(NO_INDEXES).toEqual({ encoding: 'u8', coding: 'gaps', data: '' });
  });

  it('holds exactly two overlay layers', () => {
    const [layer] = blank().transitions.layers;
    const three = { ...blank().transitions, layers: [layer, layer, layer] };
    expect(TerrainDocument.safeParse({ ...blank(), transitions: three }).success).toBe(false);
    const one = { ...blank().transitions, layers: [layer] };
    expect(TerrainDocument.safeParse({ ...blank(), transitions: one }).success).toBe(false);
  });
});
