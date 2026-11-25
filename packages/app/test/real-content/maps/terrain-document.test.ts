import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HALF_CELLS_PER_CELL, type TerrainMapFile } from '@open-northland/data';
import {
  BriefingDocument,
  type DecodedTerrain,
  type DerivedLanes,
  decodeTerrain,
  derivedLanes,
  documentTransition,
  groundLatticeOf,
  groundTable,
  MAP_FORMAT_VERSION,
  type MaterialTable,
  MetaDocument,
  materialTable,
  ScriptDocument,
  StringsDocument,
  TerrainDocument,
  writeMapDocument,
} from '@open-northland/data/map-format';
import { saveDocuments } from '@open-northland/editor/io';
import { type DocumentRef, openMapModel } from '@open-northland/editor/model';
import { type GroundRules, groundRules, triangleRankA, triangleRankB } from '@open-northland/editor/terrain';
import { liftTerrain, type TerrainTables } from '@open-northland/map-import';
import { beforeAll, describe, expect, it } from 'vitest';
import { conversionViewUnderTest, hasRealIr, mapIds, mapsDir } from '../helpers.js';

/**
 * Every decoded map of the content lifted into the v1 terrain document over the same run's IR. The
 * served file carries no road, so roads lift empty here and every road node's `lmpr` 1 is a
 * roughness exception; a synthetic `map.dat` covers roads. The map invariants prove the served files
 * parse, so this file reads them as they are.
 */

/** Lifting, decoding and comparing every map; a hang guard sized for a contended machine. */
const CORPUS_TIMEOUT_MS = 600_000;
/** The share of triangles whose material the vertex lane gives back: a floor under the 99.68% the
 *  content gives, so a rule change that loses ground fails here. */
const MATERIAL_ROUND_TRIP_FLOOR = 0.996;
/** The share of triangles of a material with block patterns that hold the pattern the editor's tile
 *  has at their cell: a floor under the content's 54.72%, so a broken tile table fails here. 103 of
 *  the 179 maps hold it on every such triangle and 49 on under 5%, which keeps the share this low. */
const PATTERN_TILE_FLOOR = 0.54;
/** The share of nodes whose stored roughness the rule gives, before the exceptions: a floor under the
 *  content's 99.97% (8,807 nodes, 7,270 of them on roads). */
const ROUGHNESS_RULE_FLOOR = 0.9995;
/** A per-object owner that no seat takes, for an unowned object. */
const NO_OWNER = -1;

/** The first index where `lane` and `expected` differ, -1 when they hold the same values; a plain
 *  loop, since a deep comparison of every map's lanes costs seconds. */
function firstDifference(lane: ArrayLike<number>, expected: ArrayLike<number> = []): number {
  const length = Math.max(lane.length, expected.length);
  for (let i = 0; i < length; i++) if (lane[i] !== expected[i]) return i;
  return -1;
}

/**
 * Per lane of the served file, the first index where the lifted document holds something else;
 * shade and roughness as the loader computes them, with the exceptions written over the rules.
 */
function differences(
  map: TerrainMapFile,
  terrain: DecodedTerrain,
  derived: DerivedLanes,
): Record<string, number> {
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
    brightness: firstDifference(derived.shade, map.brightness),
    roughness: firstDifference(derived.roughness, map.roughness),
    fish: firstDifference(
      terrain.fish.flatMap(({ hx, hy, count }) => [hx, hy, count]),
      map.fishSwarms?.flatMap(({ hx, hy, count }) => [hx, hy, count]),
    ),
  };
}

/** What the editor's ground rules give back of the ground one map stores. */
interface GroundTrip {
  readonly triangles: number;
  /** Triangles whose stored pattern is of the material the vertex lane gives them. */
  readonly keptTriangles: number;
  /** Triangles whose stored pattern is of a material with block patterns. */
  readonly tiledTriangles: number;
  /** Of those, the ones holding the pattern their material has at their cell. */
  readonly keptPatterns: number;
}

function groundTrip(terrain: DecodedTerrain, table: MaterialTable, rules: GroundRules): GroundTrip {
  const { width, height, materials, ground } = terrain;
  const voidRank = rules.materials.length - 1;
  const ranks = materials.names.map((name) => rules.rankOf(name));
  const stored = ground.patterns.map((name) => table.materialOf(name) ?? voidRank);
  const tiled = rules.materials.map(({ tool }, rank) => tool !== null && rank !== voidRank);
  const trip = { triangles: 0, keptTriangles: 0, tiledTriangles: 0, keptPatterns: 0 };
  const count = (pattern: number, rank: number, column: number, row: number): void => {
    const material = stored[pattern] ?? voidRank;
    trip.triangles++;
    if (rank === material) trip.keptTriangles++;
    if (tiled[material] !== true) return;
    trip.tiledTriangles++;
    if (ground.patterns[pattern] === rules.patternAt(material, column, row)) trip.keptPatterns++;
  };
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const cell = row * width + column;
      const cells = materials.cells;
      count(ground.a[cell] ?? 0, triangleRankA(cells, ranks, width, height, column, row), column, row);
      count(ground.b[cell] ?? 0, triangleRankB(cells, ranks, width, height, column, row), column, row);
    }
  }
  return trip;
}

/** What lifting one map showed. */
interface LiftedMap extends GroundTrip {
  readonly id: string;
  /** The warnings, and the dictionaries and lanes in which the document differs from the served file. */
  readonly mismatches: readonly string[];
  readonly shadeExceptions: number;
  readonly nodes: number;
  readonly roughnessExceptions: number;
  /** The documents a save writes after the map opened in the editor with nothing edited. */
  readonly savedDocuments: readonly string[];
}

const MAIN_DOCUMENTS: readonly DocumentRef[] = [
  { subMap: null, document: 'meta' },
  ...(['terrain', 'script', 'strings', 'briefing'] as const).map((document) => ({ subMap: null, document })),
];
const SAVED = { release: '0.9.0', at: '2026-01-01T00:00:00Z' };

/** The script, strings, briefing and meta beside the lifted terrain, empty until the importer writes a
 *  converted map's own. */
function companionDocuments(id: string) {
  const header = (document: string) => ({ document, format: MAP_FORMAT_VERSION, map: id });
  return {
    script: ScriptDocument.parse({
      header: header('script'),
      seats: [],
      relations: [],
      relationLocks: [],
      places: [],
      groups: [],
      signals: [],
      tributes: [],
      units: [],
      families: [],
      start: { papers: [], permissions: [], weather: [] },
      folders: [{ id: 'f1', rules: [] }],
      computer: [],
      modules: {},
      unparsed: [],
    }),
    strings: StringsDocument.parse({ header: header('strings'), texts: {} }),
    briefing: BriefingDocument.parse({ header: header('briefing'), pages: [] }),
    meta: MetaDocument.parse({
      header: header('meta'),
      identity: { id, revision: 1, created: SAVED, saved: SAVED },
      title: { pol: id },
      language: 'pol',
      kind: 'scenario',
      ending: { choice: 'ownRules' },
      checkedAgainst: { pack: '0'.repeat(64) },
      origin: { kind: 'original', folder: id },
      listing: { types: ['singlePlayer'] },
      subMaps: [],
      assets: [],
      intended: [],
    }),
  };
}

/** The documents a save writes after `terrain`, stored as `document`, opened in the editor beside the
 *  companion documents with nothing edited, every document a candidate. */
function savedAfterOpening(id: string, document: TerrainDocument, terrain: DecodedTerrain): string[] {
  const { meta, ...scope } = companionDocuments(id);
  const stored = {
    terrain: writeMapDocument(TerrainDocument, document),
    script: writeMapDocument(ScriptDocument, scope.script),
    strings: writeMapDocument(StringsDocument, scope.strings),
    briefing: writeMapDocument(BriefingDocument, scope.briefing),
    meta: writeMapDocument(MetaDocument, meta),
  };
  const model = openMapModel({ meta, main: { terrain, ...scope }, subMaps: new Map() });
  const save = saveDocuments(model, MAIN_DOCUMENTS, { documents: stored, subMaps: new Map() }, SAVED);
  return save.writes.map((write) => write.document);
}

function liftMap(id: string, tables: TerrainTables, rules: GroundRules): LiftedMap {
  const map = JSON.parse(readFileSync(resolve(mapsDir(), `${id}.json`), 'utf8')) as TerrainMapFile;
  const warnings: string[] = [];
  const document = liftTerrain({ id, terrain: map, roads: new Uint32Array(0) }, tables, (message) =>
    warnings.push(message),
  );
  const terrain = decodeTerrain(TerrainDocument.parse(document));
  const { kinds } = groundLatticeOf(terrain.width, terrain.height, terrain.ground, tables.grounds);
  const derived = derivedLanes(terrain, tables.grounds, kinds);
  const dictionaries = [terrain.ground.patterns, terrain.transitions.records, terrain.objects.types];
  const served = [map.ground?.patterns, map.transitions?.types, map.objects?.types];
  return {
    id,
    mismatches: [
      ...warnings,
      ...(JSON.stringify(dictionaries) === JSON.stringify(served) ? [] : ['dictionaries']),
      ...Object.entries(differences(map, terrain, derived))
        .filter(([, at]) => at !== -1)
        .map(([lane, at]) => `${lane} at ${at}`),
    ],
    ...groundTrip(terrain, tables.materials, rules),
    shadeExceptions: terrain.shade.cells.length,
    nodes: derived.roughness.length,
    roughnessExceptions: terrain.roughness.nodes.length,
    // Last: the model takes the decoded lanes as its own, though it writes none of them here.
    savedDocuments: savedAfterOpening(id, document, terrain),
  };
}

const sum = (
  maps: readonly LiftedMap[],
  field: keyof Omit<LiftedMap, 'id' | 'mismatches' | 'savedDocuments'>,
): number => maps.reduce((total, map) => total + map[field], 0);

describe.runIf(hasRealIr() && existsSync(mapsDir()))('v1 terrain documents of the content maps', () => {
  let lifted: readonly LiftedMap[] = [];
  beforeAll(() => {
    const view = conversionViewUnderTest();
    const tables = { materials: materialTable(view), grounds: groundTable(view) };
    const rules = groundRules(view);
    lifted = mapIds().map((id) => liftMap(id, tables, rules));
  }, CORPUS_TIMEOUT_MS);

  it('lift every map to a document that decodes to the served lanes', () => {
    const differing = lifted.filter(({ mismatches }) => mismatches.length > 0);
    expect(differing.map(({ id, mismatches }) => `${id}: ${mismatches.join('; ')}`)).toEqual([]);
  });

  it('keep the ground material of nearly every triangle', () => {
    expect(sum(lifted, 'keptTriangles') / sum(lifted, 'triangles')).toBeGreaterThanOrEqual(
      MATERIAL_ROUND_TRIP_FLOOR,
    );
  });

  it('hold the pattern the editor tiles a material with on over half the tiled triangles', () => {
    expect(sum(lifted, 'keptPatterns') / sum(lifted, 'tiledTriangles')).toBeGreaterThanOrEqual(
      PATTERN_TILE_FLOOR,
    );
  });

  it('store no shade exception, the rule giving every cell its stored brightness', () => {
    expect(sum(lifted, 'shadeExceptions')).toBe(0);
  });

  it('open in the editor and save with nothing written and the revision kept', () => {
    const written = lifted.filter(({ savedDocuments }) => savedDocuments.length > 0);
    expect(written.map(({ id, savedDocuments }) => `${id}: ${savedDocuments.join(', ')}`)).toEqual([]);
  });

  it('store the roughness of nearly every node by the rule, not as an exception', () => {
    expect(1 - sum(lifted, 'roughnessExceptions') / sum(lifted, 'nodes')).toBeGreaterThanOrEqual(
      ROUGHNESS_RULE_FLOOR,
    );
  });
});
