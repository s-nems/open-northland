import { MIN_OBJECT_LEVEL, NEUTRAL_TINT } from '@open-northland/data';
import { decodeTerrain, MAP_FORMAT_VERSION, TerrainDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { mapDatRoads, mapDatToTerrain } from '../../src/terrain/index.js';
import { liftTerrain } from '../../src/terrain/lift.js';
import { DUSK, DUSK_ENTRY, liftableMapDat, TERRAIN_TABLES } from '../support/maps.js';

const MAP_ID = 'synthetic';
/** The level of the synthetic map's wall, and a number no chest type has. */
const WALL_LEVEL = 100;
const NO_CHEST_TYPE = 14;

function lift(terrain: ReturnType<typeof mapDatToTerrain>, roads: Uint32Array = new Uint32Array(0)) {
  const warnings: string[] = [];
  const document = liftTerrain({ id: MAP_ID, terrain, roads }, TERRAIN_TABLES, (m) => warnings.push(m));
  return { lifted: decodeTerrain(TerrainDocument.parse(document)), warnings };
}

describe('liftTerrain', () => {
  it('lifts a map.dat with roads and an owned wall into the document columns', () => {
    const bytes = liftableMapDat();
    const warnings: string[] = [];
    const roads = mapDatRoads(bytes, (m) => warnings.push(m));
    const { lifted } = lift(mapDatToTerrain(bytes), roads);
    expect(warnings).toEqual(['emmi road lane holds 12, read as road nodes']);
    expect(lifted.header).toEqual({ document: 'terrain', format: MAP_FORMAT_VERSION, map: MAP_ID });
    expect(lifted.roads.nodes).toEqual(Uint32Array.from([1, 2, 15]));
    expect(lifted.objects).toEqual({
      names: ['tree pine', 'wall h'],
      nodes: Uint32Array.from([6, 9]),
      types: Uint16Array.from([0, 1]),
      levels: Uint8Array.from([3, 100]),
      owners: { nodes: Uint32Array.from([9]), seats: Uint8Array.from([2]) },
      chests: [],
    });
    // Snow on triangle A of cell (1, 0) reaches the vertices of cells (1, 0), (0, 1) and (1, 1).
    expect(lifted.materials).toEqual({
      names: ['snow all', 'meadow green'],
      cells: Uint16Array.from([1, 0, 0, 0]),
    });
    expect(lifted.ground).toEqual({
      names: ['meadow 01', 'snow 01'],
      a: Uint16Array.from([0, 1, 0, 0]),
      b: Uint16Array.from([0, 0, 0, 0]),
    });
    expect(lifted.transitions).toEqual({
      names: ['snow 1'],
      layers: [
        { a: Uint16Array.from([0, 0, 4, 0]), b: Uint16Array.from([1, 0, 0, 0]) },
        { a: new Uint16Array(4), b: new Uint16Array(4) },
      ],
    });
    expect(lifted.elevation).toEqual(Uint8Array.from([0, 10, 20, 250]));
    // Every cell of a 2 x 2 map lies at its edge and its 16 nodes make no continent, so the rules give
    // shade and roughness 0 throughout: the stored values beside them are the exceptions.
    expect([lifted.shade, lifted.roughness]).toEqual([
      { cells: Uint32Array.from([3]), values: Uint8Array.from([127]) },
      { nodes: Uint32Array.from([5]), values: Uint8Array.from([2]) },
    ]);
  });

  it('names an object the pack renamed as the pack spells it now, whatever the map.dat spells', () => {
    const terrain = mapDatToTerrain(liftableMapDat());
    const { objects } = terrain;
    if (objects === undefined) throw new Error('the synthetic map places no objects');
    const { lifted } = lift({ ...terrain, objects: { ...objects, types: ['noird', 'wall h'] } });
    expect(lifted.objects.names).toEqual(['njord', 'wall h']);
  });

  it("names a chest's contents by its lmlv number, and keeps a number the chest table lacks as its level", () => {
    const terrain = mapDatToTerrain(liftableMapDat(['chest wooden', 'wall h']));
    const { lifted, warnings } = lift(terrain);
    expect(lifted.objects.chests).toEqual([{ hx: 2, hy: 1, contents: 'smallStaminaPotion' }]);
    expect(lifted.objects.levels).toEqual(Uint8Array.from([MIN_OBJECT_LEVEL, WALL_LEVEL]));
    expect(warnings).toEqual([]);
    const { objects } = terrain;
    if (objects === undefined) throw new Error('the synthetic map places no objects');
    const unknown = lift({ ...terrain, objects: { ...objects, levels: [NO_CHEST_TYPE, WALL_LEVEL] } });
    expect(unknown.lifted.objects.chests).toEqual([]);
    expect(unknown.lifted.objects.levels).toEqual(Uint8Array.from([NO_CHEST_TYPE, WALL_LEVEL]));
    expect(unknown.warnings).toEqual([
      `chests of a type the chest table lacks keep the number and hand out nothing: ${NO_CHEST_TYPE}`,
    ]);
  });

  it("lifts each tinted cell as its palette entry's colour, entry 0 and one the content lacks as no tint", () => {
    const terrain = { ...mapDatToTerrain(liftableMapDat()), tints: [0, DUSK_ENTRY, 0, 0] };
    const { lifted, warnings } = lift(terrain);
    expect(lifted.tints).toEqual(Uint32Array.from([NEUTRAL_TINT, DUSK, NEUTRAL_TINT, NEUTRAL_TINT]));
    expect(warnings).toEqual([]);
    const lacking: string[] = [];
    const bare = liftTerrain(
      { id: MAP_ID, terrain, roads: new Uint32Array(0) },
      { ...TERRAIN_TABLES, palette: [] },
      (m) => lacking.push(m),
    );
    expect(bare.tints).toBeUndefined();
    expect(lacking).toEqual([
      `vertex colour entries the content's palette lacks, lifted untinted: ${DUSK_ENTRY}`,
    ]);
  });

  it('lifts a map without heights, shade, roughness, overlays or objects bare', () => {
    const { lifted, warnings } = lift({
      width: 1,
      height: 1,
      typeIds: [1],
      ground: { patterns: ['meadow 01', 'lost 01'], a: [0], b: [1] },
      fishSwarms: [{ hx: 1, hy: 0, count: 30 }],
    });
    expect(warnings).toEqual([
      'ground patterns the content lacks or gives no edit group, lifted as void: lost 01',
    ]);
    expect(lifted.fish).toEqual([{ hx: 1, hy: 0, count: 30 }]);
    expect(lifted.elevation).toEqual(new Uint8Array(1));
    expect(lifted.transitions.names).toEqual([]);
    expect(lifted.transitions.layers[0].a).toEqual(new Uint16Array(1));
    expect(lifted.objects.nodes).toHaveLength(0);
    expect(lifted.tints).toBeUndefined();
    expect([lifted.shade.cells, lifted.roughness.nodes]).toEqual([new Uint32Array(0), new Uint32Array(0)]);
  });

  it('names a dictionary entry the map.dat leaves empty, and leaves out a fish swarm off the lattice and caps an overfull one', () => {
    const terrain = mapDatToTerrain(liftableMapDat());
    const { objects, transitions, ground } = terrain;
    if (objects === undefined || transitions === undefined || ground === undefined)
      throw new Error('the synthetic map has no dictionaries');
    const { lifted, warnings } = lift({
      ...terrain,
      ground: { ...ground, patterns: [ground.patterns[0] ?? '', ''] },
      transitions: { ...transitions, types: [''] },
      objects: { ...objects, types: ['', 'wall h'] },
      fishSwarms: [
        { hx: 1, hy: 1, count: 5 },
        { hx: 4, hy: 0, count: 5 },
        { hx: 0, hy: 1, count: 50 },
      ],
    });
    expect([lifted.ground.names, lifted.transitions.names, lifted.objects.names]).toEqual([
      ['meadow 01', 'unnamed'],
      ['unnamed'],
      ['unnamed', 'wall h'],
    ]);
    expect(lifted.fish).toEqual([
      { hx: 1, hy: 1, count: 5 },
      { hx: 0, hy: 1, count: 30 },
    ]);
    expect(warnings).toEqual(
      expect.arrayContaining([
        expect.stringContaining('ground pattern entry 1'),
        expect.stringContaining('transition entry 0'),
        expect.stringContaining('landscape object entry 0'),
        "1 fish swarm(s) off the map's lattice left out",
        '1 fish swarm(s) above 30 fish start with 30',
      ]),
    );
  });

  it('refuses a map without ground and objects without levels', () => {
    expect(() => lift({ width: 1, height: 1, typeIds: [1] })).toThrow(/no ground lanes/);
    const ground = { patterns: ['meadow 01'], a: [0], b: [0] };
    const objects = { types: ['tree pine'], placements: [0, 0, 0] };
    expect(() => lift({ width: 1, height: 1, typeIds: [1], ground, objects })).toThrow(/no lmlv levels/);
  });
});
