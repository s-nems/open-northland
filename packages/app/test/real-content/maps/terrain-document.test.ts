import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HALF_CELLS_PER_CELL, type TerrainMapFile } from '@open-northland/data';
import {
  type DecodedTerrain,
  decodeTerrain,
  documentTransition,
  type MaterialTable,
  mapConversionView,
  materialTable,
  TerrainDocument,
} from '@open-northland/data/map-format';
import { liftTerrain } from '@open-northland/map-import';
import { describe, expect, it } from 'vitest';
import { contentDir, hasRealIr, rawIrUnderTest } from '../helpers.js';

/**
 * Every decoded map of the content lifted into the v1 terrain document over the same run's IR. The
 * served file carries no road, so roads lift empty here; a synthetic `map.dat` covers them. The map
 * invariants prove the served files parse, so this file reads them as they are.
 */

/** Lifting, decoding and comparing every map; a hang guard sized for a contended machine. */
const CORPUS_TIMEOUT_MS = 600_000;
/** The share of triangles whose material the vertex lane gives back: a floor under the 99.68% the
 *  content gives, so a rule change that loses ground fails here. */
const MATERIAL_ROUND_TRIP_FLOOR = 0.996;
/** A per-object owner that no seat takes, for an unowned object. */
const NO_OWNER = -1;

type ConversionRows = Parameters<typeof mapConversionView>[0];

const mapsDir = (): string => resolve(contentDir(), 'maps');

/** A map id is a dotless slug, so a dotted stem is a sidecar, not terrain. */
function mapIds(): string[] {
  return readdirSync(mapsDir())
    .filter((file) => file.endsWith('.json') && !file.slice(0, -'.json'.length).includes('.'))
    .map((file) => file.slice(0, -'.json'.length))
    .sort();
}

/** The first index where `lane` and `expected` differ, -1 when they hold the same values; a plain
 *  loop, since a deep comparison of every map's lanes costs seconds. */
function firstDifference(lane: ArrayLike<number>, expected: ArrayLike<number> = []): number {
  const length = Math.max(lane.length, expected.length);
  for (let i = 0; i < length; i++) if (lane[i] !== expected[i]) return i;
  return -1;
}

/** Per lane of the served file, the first index where the lifted document holds something else. */
function differences(map: TerrainMapFile, terrain: DecodedTerrain): Record<string, number> {
  const { ground, transitions, objects } = terrain;
  const nodesPerRow = map.width * HALF_CELLS_PER_CELL;
  const placements = [...objects.nodes].flatMap((node, i) => [
    node % nodesPerRow,
    Math.floor(node / nodesPerRow),
    objects.type[i] ?? 0,
  ]);
  const seatAt = new Map([...objects.owners.nodes].map((node, i) => [node, objects.owners.seats[i]]));
  const owners = [...objects.nodes].map((node) => seatAt.get(node) ?? NO_OWNER);
  const stored = (lane: readonly number[] | undefined) => (lane ?? []).map(documentTransition);
  return {
    'ground.a': firstDifference(ground.a, map.ground?.a),
    'ground.b': firstDifference(ground.b, map.ground?.b),
    'transitions.a1': firstDifference(transitions.a1, stored(map.transitions?.a1)),
    'transitions.b1': firstDifference(transitions.b1, stored(map.transitions?.b1)),
    'transitions.a2': firstDifference(transitions.a2, stored(map.transitions?.a2)),
    'transitions.b2': firstDifference(transitions.b2, stored(map.transitions?.b2)),
    elevation: firstDifference(terrain.elevation, map.elevation),
    tints: firstDifference(terrain.tints ?? [], map.tints),
    'objects.placements': firstDifference(placements, map.objects?.placements),
    'objects.level': firstDifference(objects.level, map.objects?.levels),
    'objects.owners': firstDifference(
      owners,
      map.objects?.owners?.map((owner) => owner ?? NO_OWNER),
    ),
    fish: firstDifference(
      terrain.fish.flatMap(({ hx, hy, count }) => [hx, hy, count]),
      map.fishSwarms?.flatMap(({ hx, hy, count }) => [hx, hy, count]),
    ),
  };
}

/**
 * Triangles whose material the lane gives back, over those whose corners lie on the map: a triangle
 * takes the lowest-priority material of its corners, A at the cell's node and the south-east and
 * south-west ones, B at its node and the east and south-east ones.
 */
function materialRoundTrip(
  terrain: DecodedTerrain,
  table: MaterialTable,
): { readonly triangles: number; readonly kept: number } {
  const { width, height, materials, ground } = terrain;
  const voidMaterial = table.names.length - 1;
  const ranked = materials.names.map((name) => table.names.indexOf(name));
  const vertex = (column: number, row: number) => ranked[materials.cells[row * width + column] ?? 0] ?? 0;
  const stored = ground.patterns.map((name) => table.materialOf(name) ?? voidMaterial);
  let triangles = 0;
  let kept = 0;
  for (let row = 0; row + 1 < height; row++) {
    // Odd rows sit half a cell east, so the south-east cell below shares this column or the next.
    const offset = row & 1;
    for (let column = 0; column < width; column++) {
      const at = row * width + column;
      const own = vertex(column, row);
      const southEast = column + offset;
      if (southEast - 1 >= 0 && southEast < width) {
        triangles++;
        const lowest = Math.max(own, vertex(southEast, row + 1), vertex(southEast - 1, row + 1));
        if (lowest === stored[ground.a[at] ?? 0]) kept++;
      }
      if (column + 1 < width && southEast < width) {
        triangles++;
        const lowest = Math.max(own, vertex(column + 1, row), vertex(southEast, row + 1));
        if (lowest === stored[ground.b[at] ?? 0]) kept++;
      }
    }
  }
  return { triangles, kept };
}

describe.runIf(hasRealIr() && existsSync(mapsDir()))('v1 terrain documents of the content maps', () => {
  it(
    'lift every map to a document that decodes to the served lanes and keeps its ground materials',
    () => {
      const table = materialTable(mapConversionView(rawIrUnderTest() as ConversionRows));
      let triangles = 0;
      let kept = 0;
      for (const id of mapIds()) {
        const map = JSON.parse(readFileSync(resolve(mapsDir(), `${id}.json`), 'utf8')) as TerrainMapFile;
        const warnings: string[] = [];
        const document = liftTerrain({ id, terrain: map, roads: new Uint32Array(0) }, table, (message) =>
          warnings.push(message),
        );
        const terrain = decodeTerrain(TerrainDocument.parse(document));
        expect(warnings, id).toEqual([]);
        expect(
          [terrain.ground.patterns, terrain.transitions.records, terrain.objects.types],
          `${id} dictionaries`,
        ).toEqual([map.ground?.patterns, map.transitions?.types, map.objects?.types]);
        const differing = Object.entries(differences(map, terrain)).filter(([, at]) => at !== -1);
        expect(differing, `${id} lanes that differ, at their first index`).toEqual([]);
        const trip = materialRoundTrip(terrain, table);
        triangles += trip.triangles;
        kept += trip.kept;
      }
      expect(kept / triangles).toBeGreaterThanOrEqual(MATERIAL_ROUND_TRIP_FLOOR);
    },
    CORPUS_TIMEOUT_MS,
  );
});
