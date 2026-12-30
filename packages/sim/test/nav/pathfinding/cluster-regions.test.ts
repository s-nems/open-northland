import { describe, expect, it } from 'vitest';
import { buildTerrainGraph, type TerrainGraph } from '../../../src/index.js';
import { ClusterRegions, NO_REGION } from '../../../src/nav/pathfinding/cluster-regions.js';
import { testContent } from '../../fixtures/content.js';
import { StampedMask } from '../../fixtures/stamped-mask.js';

const GRASS = 0;
const SIZE = 48;
/** A row through the middle of the second cluster row. */
const WALL_ROW = 24;

function open(size = SIZE): TerrainGraph {
  return buildTerrainGraph(testContent(), {
    resolution: 'half-cell',
    width: size,
    height: size,
    typeIds: new Array<number>(size * size).fill(GRASS),
  });
}

describe('ClusterRegions', () => {
  it('keeps the centre and weight of a clipped rectangle after a corner reopens', () => {
    const terrain = open(38);
    const mask = new StampedMask(terrain);
    const regions = new ClusterRegions(terrain, mask);
    const first = terrain.nodeAt(32, 32);
    const last = terrain.nodeAt(37, 37);
    regions.refresh();
    const region = regions.regionOf(first);
    expect(region).not.toBe(NO_REGION);
    expect(regions.regionOf(last)).toBe(region);
    expect(regions.centreXOf(region)).toBe(34);
    expect(regions.centreYOf(region)).toBe(34);
    const weight = regions.weightOf(region);
    mask.flip(last);
    regions.refresh();
    expect(regions.regionOf(last)).toBe(NO_REGION);
    mask.flip(last);
    regions.refresh();
    expect(regions.regionOf(last)).toBe(region);
    expect(regions.weightOf(region)).toBe(weight);
    expect(regions.verify()).toEqual([]);
  });

  it('splits a cluster a wall cuts and joins it again once the wall opens', () => {
    const terrain = open();
    const mask = new StampedMask(terrain);
    const regions = new ClusterRegions(terrain, mask);
    const above = terrain.nodeAt(20, WALL_ROW - 2);
    const below = terrain.nodeAt(20, WALL_ROW + 2);
    regions.refresh();
    expect(regions.regionOf(above)).toBe(regions.regionOf(below));

    for (let x = 0; x < SIZE; x++) mask.flip(terrain.nodeAt(x, WALL_ROW));
    regions.refresh();
    expect(regions.regionOf(above)).not.toBe(regions.regionOf(below));
    expect(regions.regionOf(terrain.nodeAt(20, WALL_ROW))).toBe(NO_REGION);
    expect(regions.linksOf(regions.regionOf(above))).not.toContain(regions.regionOf(below));
    expect(regions.verify()).toEqual([]);

    mask.flip(terrain.nodeAt(20, WALL_ROW));
    regions.refresh();
    expect(regions.regionOf(above)).toBe(regions.regionOf(below));
    expect(regions.verify()).toEqual([]);
  });
});
