import { NEUTRAL_TINT } from '@open-northland/data';
import { cellNode } from '@open-northland/render/data';
import { describe, expect, it } from 'vitest';
import {
  cellsBetween,
  emptyRegionLanes,
  fitsSomewhere,
  halfTurnedRegion,
  holdsNode,
  interiorTriangle,
  mirroredRegion,
  placedCell,
  placedNode,
  placeFits,
  placeNear,
  placeOfCells,
  type Region,
  type RegionShape,
  regionNode,
  regionSteps,
  regionTriangleRank,
  regionVertex,
  shapeOfCells,
  vertexIndexAt,
} from '../../src/model/index.js';
import { groundRules } from '../../src/terrain/ground-rules.js';
import { copyRegion } from '../../src/terrain/region/copy.js';
import { triangleRankA, triangleRankB } from '../../src/terrain/triangles.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../support/ground.js';
import { EARTH_ROAD, REGION_BOX, regionMap } from '../support/region-map.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);

/** The steps of each triangle corner from its cell's vertex, in the order of its corner mask. */
const CORNERS = {
  a: [
    [0, 0],
    [2, 2],
    [-2, 2],
  ],
  b: [
    [0, 0],
    [4, 0],
    [2, 2],
  ],
} as const;
/** The most vertices whose index a height can tag. */
const TAGS = 256;
const ALL_CORNERS = 7;

/** A region of `shape` whose every vertex is tagged by its index in `elevation`, and whose triangles'
 *  first overlays cover corners that differ from triangle to triangle, with a node object at each
 *  vertex's east neighbour's middle. */
function taggedRegion(shape: RegionShape): Region {
  const lanes = emptyRegionLanes(shape);
  const objects: number[] = [];
  for (let row = 0; row < shape.rows; row++) {
    for (let column = 0; column < shape.columns; column++) {
      const at = row * shape.columns + column;
      lanes.vertices.elevation[at] = at % TAGS;
      for (const [slot, triangle] of (['a', 'b'] as const).entries()) {
        if (!interiorTriangle(shape, row, column, triangle)) continue;
        const layer = lanes[triangle].layers[0];
        layer.record[at] = 1;
        layer.corners[at] = ((at + slot) % (ALL_CORNERS - 1)) + 1;
      }
      const [u, v] = regionVertex(shape, row, column);
      if (column + 1 < shape.columns) objects.push(regionNode(shape, u + 2, v));
    }
  }
  return {
    ...shape,
    names: { materials: [], patterns: [], transitions: ['meadow 1'], objects: ['tree 01'], roadKinds: [] },
    ...lanes,
    nodes: {
      roads: new Uint32Array(0),
      roadKinds: { at: new Uint32Array(0), kind: new Uint16Array(0) },
      roughness: { at: new Uint32Array(0), values: new Uint8Array(0) },
      objects: {
        at: Uint32Array.from(objects),
        type: new Uint32Array(objects.length),
        level: Uint8Array.from(objects, (_, index) => index % TAGS),
        owner: new Uint8Array(objects.length),
        chest: new Uint8Array(objects.length),
        tint: new Uint32Array(objects.length).fill(NEUTRAL_TINT),
        infinite: new Uint8Array(objects.length),
      },
    },
    fish: [],
    units: [],
    families: [],
    outsideFamilies: 0,
  };
}

/** Each interior triangle of `region` as the tags of its corners, sorted, mapped to the tags of the
 *  corners its first overlay covers, sorted. */
function coveredCorners(region: Region): Map<string, string> {
  const out = new Map<string, string>();
  for (let row = 0; row < region.rows; row++) {
    for (let column = 0; column < region.columns; column++) {
      const [u, v] = regionVertex(region, row, column);
      for (const triangle of ['a', 'b'] as const) {
        if (!interiorTriangle(region, row, column, triangle)) continue;
        const tags = CORNERS[triangle].map(
          ([du, dv]) => region.vertices.elevation[vertexIndexAt(region, u + du, v + dv)] ?? -1,
        );
        const mask = region[triangle].layers[0].corners[row * region.columns + column] ?? 0;
        const covered = tags.filter((_, bit) => (mask & (1 << bit)) !== 0);
        out.set([...tags].sort((p, q) => p - q).join(' '), covered.sort((p, q) => p - q).join(' '));
      }
    }
  }
  return out;
}

describe('region', () => {
  it("ranks a copied triangle by its corners' materials as the map's lane ranks it", () => {
    const { model } = regionMap(RULES);
    const { terrain } = model.main;
    const region = copyRegion(model.main, REGION_BOX, RULES);
    const regionRanks = region.names.materials.map((name) => RULES.rankOf(name));
    const mapRanks = terrain.names.materials.map((name) => RULES.rankOf(name));
    const mapRank = { a: triangleRankA, b: triangleRankB } as const;
    const seen = new Set<number>();
    for (let row = 0; row < region.rows; row++) {
      for (let column = 0; column < region.columns; column++) {
        for (const triangle of ['a', 'b'] as const) {
          if (!interiorTriangle(region, row, column, triangle)) continue;
          const onMap = mapRank[triangle](
            terrain.lanes.materials,
            mapRanks,
            terrain.width,
            terrain.height,
            REGION_BOX.minCol + column,
            REGION_BOX.minRow + row,
          );
          expect(regionTriangleRank(region, regionRanks, row, column, triangle)).toBe(onMap);
          seen.add(onMap);
        }
      }
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('a mirror twice and a half turn twice give a copied region back exactly', () => {
    const { model } = regionMap(RULES);
    const region = copyRegion(model.main, REGION_BOX, RULES);
    expect(region.units.length).toBeGreaterThan(0);
    expect(region.names.roadKinds).toEqual([EARTH_ROAD]);
    for (const axis of ['horizontal', 'vertical'] as const) {
      const once = mirroredRegion(region, axis);
      expect(once, axis).not.toEqual(region);
      expect(mirroredRegion(once, axis), axis).toEqual(region);
      // The earth road node goes with its road.
      expect(
        [...once.nodes.roadKinds.at].map((at) => once.nodes.roads.includes(at)),
        axis,
      ).toEqual([true]);
    }
    expect(halfTurnedRegion(halfTurnedRegion(region))).toEqual(region);
    // Both mirrors in either order are the half turn.
    expect(mirroredRegion(mirroredRegion(region, 'vertical'), 'horizontal')).toEqual(
      halfTurnedRegion(region),
    );
  });

  it.each([
    { columns: 7, rows: 6, shift: 0 },
    { columns: 6, rows: 5, shift: 1 },
    { columns: 5, rows: 8, shift: 1 },
  ] as const)('mirrors a %o region onto itself, each corner a triangle covers with it', (shape) => {
    const region = taggedRegion(shape);
    const flips = {
      horizontal: (u: number, v: number) => [4 * shape.columns - 2 - u, v] as const,
      vertical: (u: number, v: number) => [u, 2 * shape.rows - 2 - v] as const,
    };
    for (const axis of ['horizontal', 'vertical'] as const) {
      const mirrored = mirroredRegion(region, axis);
      // Each vertex holds what its mirror image held.
      for (let at = 0; at < shape.columns * shape.rows; at++) {
        const row = Math.floor(at / shape.columns);
        const [u, v] = flips[axis](...regionVertex(shape, row, at % shape.columns));
        expect(mirrored.vertices.elevation[vertexIndexAt(mirrored, u, v)]).toBe(
          region.vertices.elevation[at],
        );
      }
      // A triangle covers the same corners, wherever they went.
      expect(coveredCorners(mirrored), axis).toEqual(coveredCorners(region));
      // A node's object goes to its image.
      const objects = (of: Region) =>
        [...of.nodes.objects.at].map(
          (at, index) => `${regionSteps(of, at).join(',')} ${of.nodes.objects.level[index]}`,
        );
      expect(objects(mirrored).sort()).toEqual(
        [...region.nodes.objects.at]
          .map(
            (at, index) =>
              `${flips[axis](...regionSteps(region, at)).join(',')} ${region.nodes.objects.level[index]}`,
          )
          .sort(),
      );
    }
  });

  it('holds each vertex and the middle of each edge between two of its vertices', () => {
    for (const shape of [
      { columns: 4, rows: 3, shift: 0 },
      { columns: 5, rows: 4, shift: 1 },
    ] as const) {
      let nodes = 0;
      for (let v = -2; v <= 2 * shape.rows; v++)
        for (let u = -3; u <= 4 * shape.columns + 2; u++)
          if ((u - v) % 2 === 0 && holdsNode(shape, u, v)) nodes++;
      const { columns, rows } = shape;
      // Vertices, edges along the rows, and the zigzag of edges between two rows.
      expect(nodes).toBe(columns * rows + (columns - 1) * rows + (2 * columns - 1) * (rows - 1));
    }
  });

  it('lands every vertex on a vertex of the map wherever the pointer is, half a cell over when it must', () => {
    const size = { width: 40, height: 40 };
    for (const shift of [0, 1] as const) {
      const shape = { columns: 5, rows: 4, shift };
      for (let hy = 10; hy < 20; hy++) {
        for (let hx = 10; hx < 20; hx++) {
          const place = placeNear(shape, hx, hy);
          expect(placeFits(shape, place, size)).toBe(true);
          for (let row = 0; row < shape.rows; row++) {
            for (let column = 0; column < shape.columns; column++) {
              const cell = placedCell(shape, place, row, column);
              expect(Number.isInteger(cell.column)).toBe(true);
              const [u, v] = regionVertex(shape, row, column);
              const { hx: x, hy: y } = placedNode(place, u, v);
              expect([x, y]).toEqual(cellNode(cell.column, cell.row));
            }
          }
          // The region's middle lies within a cell of the pointer.
          const middle = placedNode(place, 2 * shape.columns - 1, shape.rows - 1);
          expect(Math.abs(middle.hx - hx)).toBeLessThanOrEqual(2);
          expect(Math.abs(middle.hy - hy)).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('puts a region copied from cells back on those cells, and refuses a place past the map’s edge', () => {
    const box = { minCol: 3, maxCol: 9, minRow: 5, maxRow: 11 };
    const shape = shapeOfCells(box);
    const place = placeOfCells(box);
    for (let row = 0; row < shape.rows; row++)
      for (let column = 0; column < shape.columns; column++)
        expect(placedCell(shape, place, row, column)).toEqual({
          column: box.minCol + column,
          row: box.minRow + row,
        });
    const size = { width: 10, height: 12 };
    expect(placeFits(shape, place, size)).toBe(true);
    expect(placeFits(shape, { ...place, u: place.u + 4 }, size)).toBe(false);
    expect(placeFits(shape, { ...place, v: place.v - 2 * box.minRow - 2 }, size)).toBe(false);
  });

  it('fits a region somewhere exactly where some node under the pointer lands it whole', () => {
    for (const size of [
      { width: 4, height: 3 },
      { width: 5, height: 6 },
    ])
      for (let columns = 1; columns <= size.width + 1; columns++)
        for (let rows = 1; rows <= size.height + 1; rows++)
          for (const shift of [0, 1] as const) {
            const shape = { columns, rows, shift };
            let lands = false;
            for (let hy = 0; hy < 2 * size.height && !lands; hy++)
              for (let hx = 0; hx < 2 * size.width && !lands; hx++)
                lands = placeFits(shape, placeNear(shape, hx, hy), size);
            expect(fitsSomewhere(shape, size), JSON.stringify({ shape, size })).toBe(lands);
          }
  });

  it('takes the cells a dragged rectangle meets, one at the least, inside the map', () => {
    const size = { width: 20, height: 20 };
    // Column 1 has its odd rows' vertices on node 3, column 4 its even rows' on node 8.
    expect(cellsBetween({ hx: 9, hy: 7 }, { hx: 3, hy: 2 }, size)).toEqual({
      minCol: 1,
      maxCol: 4,
      minRow: 1,
      maxRow: 3,
    });
    expect(cellsBetween({ hx: 5, hy: 5 }, { hx: 5, hy: 5 }, size)).toEqual({
      minCol: 2,
      maxCol: 2,
      minRow: 3,
      maxRow: 3,
    });
    expect(cellsBetween({ hx: -30, hy: -9 }, { hx: 90, hy: 70 }, size)).toEqual({
      minCol: 0,
      maxCol: 19,
      minRow: 0,
      maxRow: 19,
    });
  });
});
