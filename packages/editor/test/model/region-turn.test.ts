import { describe, expect, it } from 'vitest';
import {
  emptyRegionLanes,
  forEachRegionNode,
  halfTurnedRegion,
  holdsNode,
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
import { REGION_BOX, regionMap } from '../support/region-map.js';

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
    names: { materials: ['meadow'], patterns: ['meadow 1'], transitions: [], objects: ['tree 01'] },
    ...lanes,
    nodes: {
      roads: Uint32Array.from(nodes),
      roughness: { at: new Uint32Array(0), values: new Uint8Array(0) },
      objects: {
        at: Uint32Array.from(nodes),
        type: new Uint32Array(nodes.length),
        level: Uint8Array.from(nodes, (_, index) => index % TAGS),
        owner: new Uint8Array(nodes.length),
      },
    },
    fish: [],
    units: [],
    families: [],
    outsideFamilies: 0,
  };
}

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

  it.each([
    { columns: 7, rows: 4, shift: 0 },
    { columns: 6, rows: 5, shift: 1 },
    { columns: 4, rows: 7, shift: 1 },
  ] as const)('takes every node of a %o region to its own node, each vertex to its image', (shape) => {
    const region = everyNodeRegion(shape);
    const turned = quarterTurnedRegion(region);
    const places = [...turned.nodes.objects.at];
    // As many nodes, none shared, each one of the turned region's.
    expect(new Set(places).size).toBe(region.nodes.objects.at.length);
    expect(places.every((at) => holdsNode(turned, ...regionSteps(turned, at)))).toBe(true);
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
  });

  it('turned twice is the half turn on every vertex and node, and four times the region again', () => {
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
    expect(four.units).toEqual(region.units);
    expect(four.fish).toEqual(region.fish);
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
