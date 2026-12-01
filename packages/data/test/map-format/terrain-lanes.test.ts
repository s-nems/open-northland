import { describe, expect, it } from 'vitest';
import { encodeIndexSet, encodeLane, LaneError } from '../../src/map-format/lanes.js';
import { TerrainDocument } from '../../src/map-format/terrain.js';
import {
  type DecodedTerrain,
  decodeTerrain,
  documentTransition,
  encodeTerrain,
  NO_OVERLAY,
  transitionRef,
} from '../../src/map-format/terrain-lanes.js';

/** A 2 x 2 map: 4 cells, 16 nodes. */
function terrain(): DecodedTerrain {
  return {
    header: { document: 'terrain', format: 1, map: 'magiczny_las' },
    width: 2,
    height: 2,
    materials: { names: ['meadow green', 'snow 2x2'], cells: new Uint16Array([0, 1, 1, 0]) },
    ground: {
      patterns: ['meadow 01', 'snow 01', 'snow 02'],
      a: new Uint16Array([0, 1, 2, 0]),
      b: new Uint16Array([0, 0, 1, 2]),
    },
    transitions: {
      records: ['meadow snow'],
      a1: new Uint16Array([0, 1, 6, 0]),
      b1: new Uint16Array([0, 0, 0, 3]),
      a2: new Uint16Array(4),
      b2: new Uint16Array(4),
    },
    elevation: new Uint8Array([0, 120, 250, 255]),
    shade: { cells: new Uint32Array([1, 3]), values: new Uint8Array([200, 40]) },
    roughness: { nodes: new Uint32Array([5]), values: new Uint8Array([15]) },
    roads: { nodes: new Uint32Array([0, 1, 15]) },
    objects: {
      types: ['tree pine', 'wall h'],
      nodes: new Uint32Array([2, 9, 14]),
      type: new Uint16Array([0, 1, 1]),
      level: new Uint8Array([3, 100, 100]),
      owners: { nodes: new Uint32Array([9, 14]), seats: new Uint8Array([0, 15]) },
    },
    fish: [{ hx: 1, hy: 2, count: 30 }],
    picks: { transitions: new Uint32Array([2]) },
  };
}

/** A 1 x 1 map, 4 nodes, with nothing on it. */
function oneCell(): DecodedTerrain {
  const empty = new Uint32Array(0);
  return {
    header: { document: 'terrain', format: 1, map: 'wyspa' },
    width: 1,
    height: 1,
    materials: { names: ['meadow green'], cells: new Uint16Array(1) },
    ground: { patterns: ['meadow 01'], a: new Uint16Array(1), b: new Uint16Array(1) },
    transitions: {
      records: [],
      a1: new Uint16Array(1),
      b1: new Uint16Array(1),
      a2: new Uint16Array(1),
      b2: new Uint16Array(1),
    },
    elevation: new Uint8Array(1),
    shade: { cells: empty, values: new Uint8Array(0) },
    roughness: { nodes: empty, values: new Uint8Array(0) },
    roads: { nodes: empty },
    objects: {
      types: [],
      nodes: empty,
      type: new Uint16Array(0),
      level: new Uint8Array(0),
      owners: { nodes: empty, seats: new Uint8Array(0) },
    },
    fish: [],
    picks: { transitions: empty },
  };
}

function refusal(document: TerrainDocument): string {
  try {
    decodeTerrain(document);
  } catch (error) {
    if (error instanceof LaneError) return error.message;
    throw error;
  }
  throw new Error('the terrain was accepted');
}

describe('terrain lanes', () => {
  it('reads a written terrain back with each lane in the width its kind keeps', () => {
    expect(decodeTerrain(TerrainDocument.parse(encodeTerrain(terrain())))).toEqual(terrain());
    const none = new Uint32Array(0);
    const bare = {
      ...terrain(),
      shade: { cells: none, values: new Uint8Array(0) },
      objects: { ...terrain().objects, owners: { nodes: none, seats: new Uint8Array(0) } },
      picks: { transitions: none },
    };
    const stored = encodeTerrain(bare);
    expect(stored.picks.transitions).toEqual({ encoding: 'u8', data: '' });
    expect(decodeTerrain(TerrainDocument.parse(stored))).toEqual(bare);
  });

  it('writes each lane at its narrowest width and leaves an untinted tints lane out', () => {
    const untinted = encodeTerrain({ ...terrain(), tints: new Uint8Array(4) });
    expect(untinted.tints).toBeUndefined();
    expect(untinted.ground.a.encoding).toBe('u8');
    const tinted = encodeTerrain({ ...terrain(), tints: new Uint8Array([0, 0, 255, 0]) });
    expect(tinted.tints).toEqual(encodeLane([0, 0, 255, 0]));
    const wide = { ...terrain(), ground: { ...terrain().ground, a: new Uint16Array([0, 1, 2, 300]) } };
    expect(encodeTerrain(wide).ground.a.encoding).toBe('u16');
  });

  it('bounds a lane by its dictionary, transitions by six corner masks per record', () => {
    const stored = encodeTerrain(terrain());
    expect(refusal({ ...stored, ground: { ...stored.ground, patterns: [] } })).toBe(
      'ground.a: indexes ground.patterns, which holds no name',
    );
    expect(refusal({ ...stored, objects: { ...stored.objects, types: [] } })).toBe(
      'objects.type: indexes objects.types, which holds no name',
    );
    expect(refusal({ ...stored, ground: { ...stored.ground, a: encodeLane([0, 1, 3, 0]) } })).toBe(
      'ground.a[2] (x 0, y 1): value 3 is outside 0..2',
    );
    const transitions = { ...stored.transitions, b2: encodeLane([0, 0, 0, 7]) };
    expect(refusal({ ...stored, transitions })).toBe('transitions.b2[3] (x 1, y 1): value 7 is outside 0..6');
    const objects = { ...stored.objects, type: encodeLane([0, 2, 1]) };
    expect(refusal({ ...stored, objects })).toBe('objects.type[1]: value 2 is outside 0..1');
  });

  it('bounds tints by the palette, roughness by its widest value, levels from 1 and owners by the seats', () => {
    const stored = encodeTerrain(terrain());
    expect(refusal({ ...stored, tints: encodeLane([0, 0, 256, 0]) })).toBe(
      'tints[2] (x 0, y 1): value 256 is outside 0..255',
    );
    const levels = { ...stored.objects, level: encodeLane([3, 0, 100]) };
    expect(refusal({ ...stored, objects: levels })).toBe('objects.level[1]: value 0 is outside 1..255');
    const roughness = { ...stored.roughness, values: encodeLane([16]) };
    expect(refusal({ ...stored, roughness })).toBe('roughness.values[0]: value 16 is outside 0..15');
    const owners = { ...stored.objects.owners, seats: encodeLane([0, 16]) };
    expect(refusal({ ...stored, objects: { ...stored.objects, owners } })).toBe(
      'objects.owners.seats[1]: value 16 is outside 0..15',
    );
  });

  it('sizes a column by its set, a set by its grid, and puts every owner on an object', () => {
    const stored = encodeTerrain(terrain());
    const shortLevels = { ...stored.objects, level: encodeLane([3, 100]) };
    expect(refusal({ ...stored, objects: shortLevels })).toBe(
      'objects.level: 2 bytes decoded, 3 u8 values need 3',
    );
    const shade = { cells: encodeIndexSet([1, 4]), values: encodeLane([200, 40]) };
    expect(refusal({ ...stored, shade })).toBe("shade.cells[1]: index 4 lies past the grid's 4");
    const roads = { nodes: encodeIndexSet([15, 16]) };
    expect(refusal({ ...stored, roads })).toBe("roads.nodes[1]: index 16 lies past the grid's 16");
    const owners = { nodes: encodeIndexSet([9, 10]), seats: encodeLane([0, 15]) };
    expect(refusal({ ...stored, objects: { ...stored.objects, owners } })).toBe(
      'objects.owners.nodes[1]: node 10 holds no object',
    );
  });

  it('puts every fish swarm on a node of the lattice', () => {
    const stored = encodeTerrain(oneCell());
    expect(refusal({ ...stored, fish: [{ hx: 5000, hy: 5000, count: 1 }] })).toBe(
      'fish[0]: (5000, 5000) lies outside the 2 x 2 lattice',
    );
    expect(
      refusal({
        ...stored,
        fish: [
          { hx: 1, hy: 1, count: 1 },
          { hx: -1, hy: 0, count: 1 },
        ],
      }),
    ).toBe('fish[1]: (-1, 0) lies outside the 2 x 2 lattice');
  });

  it('reads a transition value back as the record and pair it was stored as, 0 as no overlay', () => {
    expect(transitionRef(NO_OVERLAY)).toBeUndefined();
    expect(transitionRef(documentTransition(255))).toBeUndefined();
    expect(transitionRef(documentTransition(0))).toEqual({ record: 0, pair: 0 });
    expect(transitionRef(documentTransition(23))).toEqual({ record: 3, pair: 5 });
  });
});
