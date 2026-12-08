import { NEUTRAL_TINT } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  emptyRegionLanes,
  forEachRegionNode,
  halfTurnedRegion,
  holdsNode,
  linePieces,
  NO_SHADE_EXCEPTION,
  quarterTurnedRegion,
  type Region,
  type RegionShape,
  regionNode,
  regionSteps,
  regionVertex,
  vertexIndexAt,
} from '../../src/model/index.js';
import { groundRules } from '../../src/terrain/ground-rules.js';
import { copyRegion } from '../../src/terrain/region/copy.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../support/ground.js';
import { EARTH_ROAD, REGION_BOX, regionMap } from '../support/region-map.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
/** The most vertices or nodes whose index a height or a level can tag. */
const TAGS = 256;

/** A region of `shape` in one ground, each vertex's height its index, and on every node an object
 *  whose level is the node's place in the walk of the region's nodes. */
function everyNodeRegion(shape: RegionShape): Region {
  const lanes = emptyRegionLanes(shape);
  for (let at = 0; at < shape.columns * shape.rows; at++) lanes.vertices.elevation[at] = at % TAGS;
  const nodes: number[] = [];
  forEachRegionNode(shape, (u, v) => nodes.push(regionNode(shape, u, v)));
  return {
    ...shape,
    names: {
      materials: ['meadow'],
      patterns: ['meadow 1'],
      transitions: [],
      objects: ['tree 01'],
      roadKinds: [],
    },
    ...lanes,
    nodes: {
      roads: Uint32Array.from(nodes),
      roadKinds: { at: new Uint32Array(0), kind: new Uint16Array(0) },
      roughness: { at: new Uint32Array(0), values: new Uint8Array(0) },
      objects: {
        at: Uint32Array.from(nodes),
        type: new Uint32Array(nodes.length),
        level: Uint8Array.from(nodes, (_, index) => index % TAGS),
        owner: new Uint8Array(nodes.length),
        chest: new Uint8Array(nodes.length),
        tint: new Uint32Array(nodes.length).fill(NEUTRAL_TINT),
        infinite: new Uint8Array(nodes.length),
      },
    },
    fish: [],
    units: [],
    families: [],
    outsideFamilies: 0,
  };
}

/** Every shape of region up to `MOST_SIDE` cells a side, with either row shift. */
const MOST_SIDE = 9;
const SHAPES: readonly RegionShape[] = Array.from({ length: MOST_SIDE * MOST_SIDE * 2 }, (_, at) => ({
  columns: (at % MOST_SIDE) + 1,
  rows: (Math.floor(at / MOST_SIDE) % MOST_SIDE) + 1,
  shift: (at >= MOST_SIDE * MOST_SIDE ? 1 : 0) as 0 | 1,
}));

describe('quarter turn', () => {
  it.each([
    { columns: 7, rows: 4, shift: 0 },
    { columns: 5, rows: 6, shift: 1 },
    { columns: 1, rows: 3, shift: 0 },
  ] as const)('of a %o region of one ground is a region of that ground, its columns its rows', (shape) => {
    const turned = quarterTurnedRegion(everyNodeRegion(shape));
    expect({ columns: turned.columns, rows: turned.rows }).toEqual({
      columns: shape.rows,
      rows: shape.columns,
    });
    expect(new Set(turned.vertices.materials)).toEqual(new Set([0]));
    expect(turned.names.materials).toEqual(['meadow']);
  });

  it('takes every node of each region up to 9 x 9 to its own node, each vertex to its image', () => {
    for (const shape of SHAPES) {
      const region = everyNodeRegion(shape);
      const turned = quarterTurnedRegion(region);
      const places = [...turned.nodes.objects.at];
      // As many nodes, none shared, each one of the turned region's.
      const named = JSON.stringify(shape);
      expect(new Set(places).size, named).toBe(region.nodes.objects.at.length);
      expect(
        places.every((at) => holdsNode(turned, ...regionSteps(turned, at))),
        named,
      ).toBe(true);
      // The vertex of row k and column j lands on row j, column rows - 1 - k, its object with it.
      for (let row = 0; row < shape.rows; row++) {
        for (let column = 0; column < shape.columns; column++) {
          const image = regionVertex(turned, column, shape.rows - 1 - row);
          expect(turned.vertices.elevation[vertexIndexAt(turned, ...image)]).toBe(
            region.vertices.elevation[row * shape.columns + column],
          );
          const from = region.nodes.objects.at.indexOf(
            regionNode(region, ...regionVertex(region, row, column)),
          );
          expect(turned.nodes.objects.at[from]).toBe(regionNode(turned, ...image));
        }
      }
    }
  });

  it('turned twice has the half turn’s grounds, heights and tints, and turned four times is the region again', () => {
    const { model } = regionMap(RULES);
    const region = copyRegion(model.main, REGION_BOX, RULES);
    const twice = quarterTurnedRegion(quarterTurnedRegion(region));
    const half = halfTurnedRegion(region);
    for (const lane of ['materials', 'elevation', 'tints'] as const)
      expect(twice.vertices[lane], lane).toEqual(half.vertices[lane]);
    const four = quarterTurnedRegion(quarterTurnedRegion(twice));
    expect(four.vertices.materials).toEqual(region.vertices.materials);
    expect(four.nodes.objects).toEqual(region.nodes.objects);
    expect(four.nodes.roads).toEqual(region.nodes.roads);
    expect(four.nodes.roadKinds).toEqual(region.nodes.roadKinds);
    // The earth road node stays a road node of each turn, earth still.
    expect(region.names.roadKinds).toEqual([EARTH_ROAD]);
    for (const turned of [quarterTurnedRegion(region), twice]) {
      expect(turned.names.roadKinds).toEqual([EARTH_ROAD]);
      expect([...turned.nodes.roadKinds.at].map((at) => turned.nodes.roads.includes(at))).toEqual([true]);
    }
    expect(four.units).toEqual(region.units);
    expect(four.fish).toEqual(region.fish);
  });

  it('keeps a road along a row in one piece and breaks one along a slant into pieces', () => {
    const shape = { columns: 7, rows: 7, shift: 0 } as const;
    const region = everyNodeRegion(shape);
    const line = (du: number, dv: number): Region => {
      const [u0, v0] = regionVertex(shape, 0, 0);
      const nodes: number[] = [];
      for (let step = 0; holdsNode(shape, u0 + du * step, v0 + dv * step); step++)
        nodes.push(regionNode(shape, u0 + du * step, v0 + dv * step));
      return { ...region, nodes: { ...region.nodes, roads: Uint32Array.from(nodes) } };
    };
    // Along the first row a node lies two steps from the next; down a slant one step each way.
    const row = line(2, 0);
    const slant = line(1, 1);
    expect([linePieces(row).roads, linePieces(slant).roads]).toEqual([1, 1]);
    expect(linePieces(quarterTurnedRegion(row)).roads).toBe(1);
    expect(linePieces(quarterTurnedRegion(slant)).roads).toBeGreaterThan(1);
  });

  it('resamples every triangle to the rule’s tile and overlays, and leaves the hand picks and exceptions', () => {
    const { model } = regionMap(RULES);
    const region = copyRegion(model.main, REGION_BOX, RULES);
    expect(region.a.picked.some((picked) => picked !== 0)).toBe(true);
    const turned = quarterTurnedRegion(region);
    for (const triangle of [turned.a, turned.b]) {
      expect(triangle.picked.every((picked) => picked === 0)).toBe(true);
      for (const layer of triangle.layers) {
        expect(layer.record.every((record) => record === 0)).toBe(true);
        expect(layer.ruledCorners.every((corners) => corners === 0)).toBe(true);
      }
    }
    // Each interior triangle takes the rule's tile; the region's last row has none.
    expect(turned.a.tiled.slice(0, turned.columns).some((tiled) => tiled === 1)).toBe(true);
    expect(turned.b.tiled.slice(-turned.columns).every((tiled) => tiled === 0)).toBe(true);
    expect(turned.vertices.shade.every((shade) => shade === NO_SHADE_EXCEPTION)).toBe(true);
    expect(turned.nodes.roughness.at).toHaveLength(0);
    expect(turned.units.map(({ unit }) => unit)).toEqual(region.units.map(({ unit }) => unit));
  });
});
