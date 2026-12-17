import { describe, expect, it } from 'vitest';
import type { MapConversionView } from '../../src/content/conversion-view.js';
import { GROUND_KINDS, inferMaterials, materialTable, nodeMaterial } from '../../src/terrain/materials.js';

const LAND = 2;
const VOID = 0;

const VIEW: Pick<MapConversionView, 'patterns' | 'pointTypes'> = {
  patterns: [
    { editName: 'border', editGroups: ['misc'], logicType: VOID },
    // `green all` is the larger group, so the meadow patterns take the group listed second.
    { editName: 'meadow 01', editGroups: ['green all', 'meadow green'], logicType: LAND },
    { editName: 'meadow 02', editGroups: ['green all', 'meadow green'], logicType: LAND },
    { editName: 'dark 01', editGroups: ['green all', 'meadow dark'], logicType: LAND },
    // Two groups of one pattern each: the first listed is the material.
    { editName: 'snow 01', editGroups: ['snow 2x2', 'snow all'], logicType: LAND },
    // Two kinds match; `water bright` has the smaller group and wins.
    { editName: 'shallow 01', editGroups: ['water shallow', 'water all', 'water bright'], logicType: LAND },
    { editName: 'water 01', editGroups: ['water all'], logicType: LAND },
    { editName: 'lava 01', editGroups: ['lava all'], logicType: LAND },
    // Of no listed kind both: they keep their content order, not their names'.
    { editName: 'overlay road', editGroups: ['road all'], logicType: LAND },
    { editName: 'plaster 01', editGroups: ['plaster 1x1'], logicType: LAND },
    // Without an edit group: void at logic type 0, else no material.
    { editName: 'border 02', editGroups: [], logicType: VOID },
    { editName: 'loose 01', editGroups: [], logicType: LAND },
  ],
  pointTypes: [
    { name: 'Meadow', patternGroup: 'Meadow Green' },
    { name: 'meadow dark', patternGroup: 'meadow dark' },
    { name: 'water', patternGroup: 'water all' },
    { name: 'water bright', patternGroup: 'water bright' },
    { name: 'snow', patternGroup: 'snow all' },
    { name: 'lava', patternGroup: 'lava all' },
    { name: 'Road', patternGroup: 'road all' },
  ],
};

describe('ground materials', () => {
  it('ranks each pattern smallest edit group by its ground kind, the unranked below and void last', () => {
    const table = materialTable(VIEW);
    expect(table.names).toEqual([
      'snow 2x2',
      'meadow green',
      'meadow dark',
      'lava all',
      'water shallow',
      'water all',
      'road all',
      'plaster 1x1',
      'misc',
    ]);
    expect(table.materialOf('meadow 02')).toBe(table.names.indexOf('meadow green'));
    expect(table.materialOf('border 02')).toBe(table.names.indexOf('misc'));
    expect(table.materialOf('loose 01')).toBeUndefined();
    expect(table.materialOf('meadow 99')).toBeUndefined();
  });

  it('gives each pattern its ground kind, the one of the smaller group when two match', () => {
    const table = materialTable(VIEW);
    const kind = (editName: string) => GROUND_KINDS[table.kindOf(editName) ?? -1];
    expect(['meadow 02', 'dark 01', 'shallow 01', 'water 01'].map(kind)).toEqual([
      'meadow',
      'meadow dark',
      'water bright',
      'water',
    ]);
    // A kind the priority leaves out, no kind, no edit group, no such pattern.
    expect(['overlay road', 'plaster 01', 'border 02', 'meadow 99'].map(table.kindOf)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('refuses a content set without a void pattern', () => {
    expect(() => materialTable({ ...VIEW, patterns: VIEW.patterns.slice(1) })).toThrow(/logic type 0/);
  });

  it('gives each vertex the highest material among the triangles that touch it', () => {
    // 4 x 4 cells of meadow: snow on triangle A of (1, 1), an odd row, and on triangle B of (2, 2), an
    // even one; cell (0, 0) names a pattern the content lacks.
    const patterns = ['meadow 01', 'snow 01', 'lost 01'];
    const a = new Uint16Array(16);
    const b = new Uint16Array(16);
    a[0] = 2;
    b[0] = 2;
    a[5] = 1;
    b[10] = 1;
    const { names, cells } = inferMaterials(
      { width: 4, height: 4, names: patterns, a, b },
      materialTable(VIEW),
    );
    expect(names).toEqual(['snow 2x2', 'meadow green', 'misc']);
    // biome-ignore format: one row of cells per line
    expect([...cells]).toEqual([
      2, 1, 1, 1,
      1, 0, 1, 1,
      1, 0, 0, 0,
      1, 1, 0, 1,
    ]);
  });

  it("gives each node the highest material among the triangles that touch it, a vertex its cell's", () => {
    // 4 x 4 cells of meadow with snow on triangle A of cell (1, 1), whose centre node is (3, 2).
    const patterns = ['meadow 01', 'snow 01'];
    const a = new Uint16Array(16);
    const b = new Uint16Array(16);
    a[5] = 1;
    const ground = { width: 4, height: 4, names: patterns, a, b };
    const table = materialTable(VIEW);
    const inferred = inferMaterials(ground, table);
    const name = (hx: number, hy: number): string | undefined =>
      table.names[nodeMaterial(ground, table, hx, hy)];
    for (let row = 0; row < ground.height; row++) {
      for (let column = 0; column < ground.width; column++) {
        const vertex = inferred.names[inferred.cells[row * ground.width + column] ?? -1];
        expect(name(2 * column + (row & 1), 2 * row)).toBe(vertex);
      }
    }
    // Inside the snow triangle, on its edge with meadow, and past every triangle of the map.
    expect([name(3, 3), name(2, 3), name(5, 1), name(-2, 0)]).toEqual([
      'snow 2x2',
      'snow 2x2',
      'meadow green',
      'misc',
    ]);
  });
});
