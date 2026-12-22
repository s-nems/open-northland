import { CHEST_TYPES, NEUTRAL_TINT } from '@open-northland/data';
import { decodeTerrain, encodeTerrain, TerrainDocument, writeMapDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  decodedGroundOf,
  decodedTerrainOf,
  editorTerrainOf,
  IN_SET,
  NO_CHEST,
  NO_OBJECT,
  NO_OWNER,
  NO_ROAD_KIND,
  NO_ROUGHNESS_EXCEPTION,
  NO_SHADE_EXCEPTION,
  redecodedGroundOf,
  redecodedTerrainOf,
  TERRAIN_LANES,
  type TerrainDictionary,
  type TerrainLane,
} from '../../src/model/terrain.js';
import {
  FIXTURE_TINT,
  FIXTURE_TINT_CELL,
  plainTerrainDocument,
  ROAD_KINDS,
  terrainDocument,
} from '../fixtures/map.js';

const textOf = (document: TerrainDocument) => writeMapDocument(TerrainDocument, document);

describe('editor terrain', () => {
  it('writes a terrain read into its lanes back to the same document, with or without tints', () => {
    for (const document of [terrainDocument(), plainTerrainDocument()]) {
      const terrain = editorTerrainOf(decodeTerrain(document));
      expect(textOf(encodeTerrain(decodedTerrainOf(terrain)))).toBe(textOf(document));
    }
  });

  it('holds each set member and object at its own cell or node', () => {
    const { lanes, names } = editorTerrainOf(decodeTerrain(terrainDocument()));
    // Nodes 2, 9 and 20 hold the tree, the stone and the wall of seat 1; node 5 a roughness of 3.
    expect([2, 9, 20, 0].map((node) => lanes.objectType[node])).toEqual([0, 1, 2, NO_OBJECT]);
    expect([2, 9, 20].map((node) => lanes.objectLevel[node])).toEqual([3, 1, 100]);
    expect([20, 2].map((node) => lanes.objectOwner[node])).toEqual([1, NO_OWNER]);
    expect([7, 8, 13, 9].map((node) => lanes.roads[node])).toEqual([IN_SET, IN_SET, IN_SET, 0]);
    // Road node 8 is earth, the other road nodes stone.
    expect(names.roadKinds).toEqual(ROAD_KINDS);
    expect([8, 7].map((node) => lanes.roadKind[node])).toEqual([0, NO_ROAD_KIND]);
    expect([5, 4].map((node) => lanes.roughness[node])).toEqual([3, NO_ROUGHNESS_EXCEPTION]);
    expect([4, 3].map((cell) => lanes.shade[cell])).toEqual([200, NO_SHADE_EXCEPTION]);
    expect([1, 2].map((cell) => lanes.picks[cell])).toEqual([IN_SET, 0]);
    expect([FIXTURE_TINT_CELL, 0].map((cell) => lanes.tints[cell])).toEqual([FIXTURE_TINT, NEUTRAL_TINT]);
  });

  it('writes a road kind only where a road lies, and no kinds once no kinded road is left', () => {
    const terrain = editorTerrainOf(decodeTerrain(terrainDocument()));
    // A kind left on node 9, which holds no road, is not written.
    terrain.lanes.roadKind[9] = 0;
    expect(textOf(encodeTerrain(decodedTerrainOf(terrain)))).toBe(textOf(terrainDocument()));
    terrain.lanes.roads[8] = 0;
    expect(encodeTerrain(decodedTerrainOf(terrain)).roads.kinds).toBeUndefined();
  });

  it("holds a chest's contents at its node by number and writes them back by name", () => {
    const stored = terrainDocument();
    // Node 9, (3, 1) of the 6-node-wide lattice, holds the stone.
    const chests = [{ hx: 3, hy: 1, contents: 'wolves' }];
    const document = TerrainDocument.parse({ ...stored, objects: { ...stored.objects, chests } });
    const terrain = editorTerrainOf(decodeTerrain(document));
    expect([9, 2].map((node) => terrain.lanes.objectChest[node])).toEqual([CHEST_TYPES.wolves, NO_CHEST]);
    expect(textOf(encodeTerrain(decodedTerrainOf(terrain)))).toBe(textOf(document));
  });

  it('gathers again only the sets of the lanes and names that changed, as a whole decoding does', () => {
    const terrain = editorTerrainOf(decodeTerrain(terrainDocument()));
    let decoded = decodedTerrainOf(terrain);
    let ground = decodedGroundOf(terrain);
    // Each lane changed at its second index in turn, then the object names grown.
    for (const lane of Object.keys(TERRAIN_LANES) as TerrainLane[]) {
      const values = terrain.lanes[lane];
      values[1] = values[1] === 0 ? 1 : 0;
      const changed = { lanes: new Set([lane]), names: new Set<TerrainDictionary>() };
      decoded = redecodedTerrainOf(decoded, terrain, changed);
      expect(decoded, lane).toEqual(decodedTerrainOf(terrain));
      ground = redecodedGroundOf(ground, terrain, changed);
      expect(ground, lane).toEqual(decodedGroundOf(terrain));
    }
    terrain.names.objects.push('stone 02');
    decoded = redecodedTerrainOf(decoded, terrain, { lanes: new Set(), names: new Set(['objects']) });
    expect(decoded).toEqual(decodedTerrainOf(terrain));
  });
});
