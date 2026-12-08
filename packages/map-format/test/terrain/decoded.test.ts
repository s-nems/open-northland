import { NEUTRAL_TINT, TINT_COLOUR_MAX } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  type DecodedTerrain,
  decodeTerrain,
  documentTransition,
  encodeTerrain,
  NO_OVERLAY,
  transitionRef,
} from '../../src/terrain/decoded.js';
import { TerrainDocument } from '../../src/terrain/document.js';
import { encodeIndexSet, encodeLane, LaneError } from '../../src/terrain/lanes.js';
import { MAP_FORMAT_VERSION } from '../../src/version.js';

/** A tint colour, the shipped maps' evening dusk. */
const DUSK = 0x675e57;

/** A 2 x 2 map: 4 cells, 16 nodes. */
function terrain(): DecodedTerrain {
  return {
    header: { document: 'terrain', format: MAP_FORMAT_VERSION, map: 'magiczny_las' },
    width: 2,
    height: 2,
    materials: { names: ['meadow green', 'snow 2x2'], cells: new Uint16Array([0, 1, 1, 0]) },
    ground: {
      names: ['meadow 01', 'snow 01', 'snow 02'],
      a: new Uint16Array([0, 1, 2, 0]),
      b: new Uint16Array([0, 0, 1, 2]),
    },
    transitions: {
      names: ['meadow snow'],
      layers: [
        { a: new Uint16Array([0, 1, 6, 0]), b: new Uint16Array([0, 0, 0, 3]) },
        { a: new Uint16Array(4), b: new Uint16Array(4) },
      ],
    },
    elevation: new Uint8Array([0, 120, 250, 255]),
    shade: { cells: new Uint32Array([1, 3]), values: new Uint8Array([200, 40]) },
    roughness: { nodes: new Uint32Array([5]), values: new Uint8Array([15]) },
    roads: { nodes: new Uint32Array([0, 1, 15]) },
    objects: {
      names: ['tree pine', 'wall h'],
      nodes: new Uint32Array([2, 9, 14]),
      types: new Uint16Array([0, 1, 1]),
      levels: new Uint8Array([3, 100, 100]),
      owners: { nodes: new Uint32Array([9, 14]), seats: new Uint8Array([0, 15]) },
      chests: [],
    },
    fish: [{ hx: 1, hy: 2, count: 30 }],
    picks: { transitions: new Uint32Array([2]) },
  };
}

/** A 1 x 1 map, 4 nodes, with nothing on it. */
function oneCell(): DecodedTerrain {
  const empty = new Uint32Array(0);
  return {
    header: { document: 'terrain', format: MAP_FORMAT_VERSION, map: 'wyspa' },
    width: 1,
    height: 1,
    materials: { names: ['meadow green'], cells: new Uint16Array(1) },
    ground: { names: ['meadow 01'], a: new Uint16Array(1), b: new Uint16Array(1) },
    transitions: {
      names: [],
      layers: [
        { a: new Uint16Array(1), b: new Uint16Array(1) },
        { a: new Uint16Array(1), b: new Uint16Array(1) },
      ],
    },
    elevation: new Uint8Array(1),
    shade: { cells: empty, values: new Uint8Array(0) },
    roughness: { nodes: empty, values: new Uint8Array(0) },
    roads: { nodes: empty },
    objects: {
      names: [],
      nodes: empty,
      types: new Uint16Array(0),
      levels: new Uint8Array(0),
      owners: { nodes: empty, seats: new Uint8Array(0) },
      chests: [],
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
    expect(stored.picks.transitions).toEqual({ encoding: 'u8', coding: 'gaps', data: '' });
    expect(decodeTerrain(TerrainDocument.parse(stored))).toEqual(bare);
  });

  it('writes each lane at its narrowest width and leaves an untinted tints lane out', () => {
    const untinted = encodeTerrain({ ...terrain(), tints: new Uint32Array(4).fill(NEUTRAL_TINT) });
    expect(untinted.tints).toBeUndefined();
    expect(untinted.ground.a.encoding).toBe('u8');
    const tints = new Uint32Array([NEUTRAL_TINT, NEUTRAL_TINT, DUSK, NEUTRAL_TINT]);
    const tinted = encodeTerrain({ ...terrain(), tints });
    expect(tinted.tints).toEqual({ cells: encodeIndexSet([2]), values: encodeLane([DUSK]) });
    expect(decodeTerrain(TerrainDocument.parse(tinted)).tints).toEqual(tints);
    const wide = { ...terrain(), ground: { ...terrain().ground, a: new Uint16Array([0, 1, 2, 300]) } };
    expect(encodeTerrain(wide).ground.a.encoding).toBe('u16');
  });

  it('bounds a lane by its dictionary, transitions by six corner masks per record', () => {
    const stored = encodeTerrain(terrain());
    expect(refusal({ ...stored, ground: { ...stored.ground, names: [] } })).toBe(
      'ground.a: indexes ground.names, which holds no name',
    );
    expect(refusal({ ...stored, objects: { ...stored.objects, names: [] } })).toBe(
      'objects.types: indexes objects.names, which holds no name',
    );
    expect(refusal({ ...stored, ground: { ...stored.ground, a: encodeLane([0, 1, 3, 0]) } })).toBe(
      'ground.a[2] (x 0, y 1): value 3 is outside 0..2',
    );
    const [over, under] = stored.transitions.layers;
    const transitions: TerrainDocument['transitions'] = {
      ...stored.transitions,
      layers: [over, { ...under, b: encodeLane([0, 0, 0, 7]) }],
    };
    expect(refusal({ ...stored, transitions })).toBe(
      'transitions.layers.1.b[3] (x 1, y 1): value 7 is outside 0..6',
    );
    const objects = { ...stored.objects, types: encodeLane([0, 2, 1]) };
    expect(refusal({ ...stored, objects })).toBe('objects.types[1]: value 2 is outside 0..1');
  });

  it('bounds tints to a colour but the neutral one, roughness by its widest value, levels from 1 and owners by the seats', () => {
    const stored = encodeTerrain(terrain());
    const tints = (values: readonly number[]) => ({ cells: encodeIndexSet([2]), values: encodeLane(values) });
    expect(refusal({ ...stored, tints: tints([TINT_COLOUR_MAX + 1]) })).toBe(
      `tints.values[0]: value ${TINT_COLOUR_MAX + 1} is outside 0..${TINT_COLOUR_MAX}`,
    );
    expect(refusal({ ...stored, tints: tints([NEUTRAL_TINT]) })).toBe(
      'tints.values[0]: holds the neutral tint, which is left out instead',
    );
    const levels = { ...stored.objects, levels: encodeLane([3, 0, 100]) };
    expect(refusal({ ...stored, objects: levels })).toBe('objects.levels[1]: value 0 is outside 1..255');
    const roughness = { ...stored.roughness, values: encodeLane([16]) };
    expect(refusal({ ...stored, roughness })).toBe('roughness.values[0]: value 16 is outside 0..15');
    const owners = { ...stored.objects.owners, seats: encodeLane([0, 16]) };
    expect(refusal({ ...stored, objects: { ...stored.objects, owners } })).toBe(
      'objects.owners.seats[1]: value 16 is outside 0..15',
    );
  });

  it('sizes a column by its set, a set by its grid, and puts every owner on an object', () => {
    const stored = encodeTerrain(terrain());
    const shortLevels = { ...stored.objects, levels: encodeLane([3, 100]) };
    expect(refusal({ ...stored, objects: shortLevels })).toBe(
      'objects.levels: 2 bytes decoded, 3 u8 values need 3',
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

  it('bounds object tints to a colour but the neutral one and puts each on an object', () => {
    const stored = encodeTerrain(terrain());
    const tinted = (nodes: readonly number[], values: readonly number[]) =>
      refusal({
        ...stored,
        objects: { ...stored.objects, tints: { nodes: encodeIndexSet(nodes), values: encodeLane(values) } },
      });
    expect(tinted([9], [NEUTRAL_TINT])).toBe(
      'objects.tints.values[0]: holds the neutral tint, which is left out instead',
    );
    expect(tinted([9], [TINT_COLOUR_MAX + 1])).toBe(
      `objects.tints.values[0]: value ${TINT_COLOUR_MAX + 1} is outside 0..${TINT_COLOUR_MAX}`,
    );
    expect(tinted([10], [DUSK])).toBe('objects.tints.nodes[0]: node 10 holds no object');
  });

  it('round-trips infinite deposits, leaves empty sets out, and puts each on an object', () => {
    const withInfinite = {
      ...terrain(),
      objects: { ...terrain().objects, infinite: new Uint32Array([9]) },
    };
    expect(decodeTerrain(TerrainDocument.parse(encodeTerrain(withInfinite)))).toEqual(withInfinite);
    const none = { ...terrain(), objects: { ...terrain().objects, infinite: new Uint32Array(0) } };
    expect(encodeTerrain(none).objects.infinite).toBeUndefined();
    const stored = encodeTerrain(terrain());
    expect(
      refusal({
        ...stored,
        objects: { ...stored.objects, infinite: encodeIndexSet([10]) },
      }),
    ).toBe('objects.infinite[0]: node 10 holds no object');
  });

  it('reads road kinds back, leaves them out when every road is stone, and puts each on a road', () => {
    const kinds = {
      names: ['overlay road earth'],
      nodes: new Uint32Array([1, 15]),
      values: new Uint16Array([0, 0]),
    };
    const kinded = { ...terrain(), roads: { ...terrain().roads, kinds } };
    expect(decodeTerrain(TerrainDocument.parse(encodeTerrain(kinded)))).toEqual(kinded);
    const none = { names: ['overlay road earth'], nodes: new Uint32Array(0), values: new Uint16Array(0) };
    expect(
      encodeTerrain({ ...terrain(), roads: { ...terrain().roads, kinds: none } }).roads.kinds,
    ).toBeUndefined();
    const stored = encodeTerrain(kinded);
    const offRoad = {
      ...stored.roads,
      kinds: { names: kinds.names, nodes: encodeIndexSet([1, 2]), values: encodeLane([0, 0]) },
    };
    expect(refusal({ ...stored, roads: offRoad })).toBe('roads.kinds.nodes[1]: node 2 holds no road');
    const unnamed = {
      ...stored.roads,
      kinds: { names: kinds.names, nodes: encodeIndexSet([1, 15]), values: encodeLane([0, 1]) },
    };
    expect(refusal({ ...stored, roads: unnamed })).toMatch(/^roads\.kinds\.values\[1\]/);
  });

  it("puts each chest's contents on an object, one per node", () => {
    // Which objects are chests the pack says; the lanes only put each entry on an object.
    const chests: DecodedTerrain['objects']['chests'] = [{ hx: 2, hy: 0, contents: 'wolves' }];
    const withChest = { ...terrain(), objects: { ...terrain().objects, chests } };
    const stored = encodeTerrain(withChest);
    expect(decodeTerrain(TerrainDocument.parse(stored))).toEqual(withChest);
    const at = (hx: number, hy: number) => ({ hx, hy, contents: 'empty' as const });
    expect(refusal({ ...stored, objects: { ...stored.objects, chests: [at(3, 0)] } })).toBe(
      'objects.chests[0]: (3, 0) holds no object',
    );
    // Node 9, (1, 2), holds an object; the column past the lattice's edge does not alias it.
    expect(refusal({ ...stored, objects: { ...stored.objects, chests: [at(5, 1)] } })).toBe(
      'objects.chests[0]: (5, 1) holds no object',
    );
    expect(refusal({ ...stored, objects: { ...stored.objects, chests: [at(2, 0), at(2, 0)] } })).toBe(
      'objects.chests[1]: repeats the node (2, 0)',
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
