import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { mapContentNamesOf } from '@open-northland/content/map/content-names';
import { decodeTerrainDocument } from '@open-northland/content/map/ground';
import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { IR_VERSION } from '@open-northland/data/ir-version';
import { saveDocuments } from '@open-northland/editor/io';
import { type DocumentRef, openMapModel } from '@open-northland/editor/model';
import {
  BARE_LAYER,
  type GroundRules,
  groundRules,
  LAYERS_PER_CELL,
  ruledLayer,
  ruledLayers,
  triangleKinds,
  triangleRankA,
  triangleRankB,
  VOID_KIND,
} from '@open-northland/editor/terrain';
import {
  type DecodedTerrain,
  type GroundView,
  type MapContentNames,
  MapConversionView,
  type MaterialTable,
  mapConversionViewPath,
  mapIdOfStem,
  mapStageRefusals,
  materialTable,
  transitionRef,
} from '@open-northland/map-format';
import { PAIR_BY_CORNERS } from '@open-northland/render/data';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  contentDir,
  conversionViewUnderTest,
  groundViewUnderTest,
  hasRealIr,
  mapIds,
  mapsDir,
  rawIrUnderTest,
  transitionRecordsUnderTest,
} from '../helpers.js';
import { servedScript, servedTextDocuments } from './served-documents.js';

/** The v1 terrain documents the content serves, read as the loader reads them, and each map whole
 *  with its other served documents. */

/** Decoding every map; a hang guard sized for a contended machine. */
const CORPUS_TIMEOUT_MS = 600_000;
/** The share of triangles whose material the vertex lane gives back: a floor under the 99.68% the
 *  content gives, so a rule change that loses ground fails here. */
const MATERIAL_ROUND_TRIP_FLOOR = 0.996;
/** The share of triangles of a material with block patterns that hold the pattern the editor's tile
 *  has at their cell: a floor under the content's 42.86%, so a broken tile table fails here. 99 of
 *  the 227 maps hold it on every such triangle and 92 on under 5%, which keeps the share this low;
 *  the original games' own maps tile 15% of theirs. */
const PATTERN_TILE_FLOOR = 0.42;
/** The share of land triangles with an overlay, stored or due, whose two layers the transition rule
 *  gives as stored, kind and corners: a floor under the content's 98.58%. Void triangles are left
 *  out: maps store an overlay on some and none on others, and it never shows. */
const TRANSITION_RULE_FLOOR = 0.985;
/** The same share with a triangle that stores the rule's first layer twice counted as given: a floor
 *  under the content's 99.32%, so the rest of the difference stays what it is. */
const TRANSITION_RULE_DOUBLED_FLOOR = 0.993;
/** The share of nodes whose stored roughness the rule gives, before the exceptions: a floor under the
 *  content's 99.995% (1,537 exceptions). */
const ROUGHNESS_RULE_FLOOR = 0.99994;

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
  const stored = ground.names.map((name) => table.materialOf(name) ?? voidRank);
  const tiled = rules.materials.map(({ tool }, rank) => tool !== null && rank !== voidRank);
  const trip = { triangles: 0, keptTriangles: 0, tiledTriangles: 0, keptPatterns: 0 };
  const count = (pattern: number, rank: number, column: number, row: number): void => {
    const material = stored[pattern] ?? voidRank;
    trip.triangles++;
    if (rank === material) trip.keptTriangles++;
    if (tiled[material] !== true) return;
    trip.tiledTriangles++;
    if (ground.names[pattern] === rules.patternAt(material, column, row)) trip.keptPatterns++;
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

/** What the transition rule gives back of the overlays one map stores. */
interface TransitionTrip {
  /** Land triangles that store an overlay or are due one by the rule. */
  readonly overlaid: number;
  /** Of those, the ones whose two layers the rule gives as stored. */
  readonly ruledOverlays: number;
  /** Of the others, the ones that store the rule's first layer in both layers, the rule giving one. */
  readonly doubledOverlays: number;
}

function transitionTrip(terrain: DecodedTerrain, { transitions: rule }: GroundRules): TransitionTrip {
  const { width, height, ground, transitions } = terrain;
  const patternKinds = ground.names.map((name) => rule.kindOf(name));
  const kindOf = (lane: ArrayLike<number>) => (cell: number) => patternKinds[lane[cell] ?? -1] ?? VOID_KIND;
  const whole = { minCol: 0, maxCol: width - 1, minRow: 0, maxRow: height - 1 };
  const kinds = triangleKinds(width, whole, kindOf(ground.a), kindOf(ground.b));
  const ruled = ruledLayers(width, height, kinds, whole, rule.drawn);
  const recordKinds = transitions.names.map((name) => rule.kindOfRecord(name));
  const [over, under] = transitions.layers;
  const storedLayer = (lane: ArrayLike<number>, cell: number, triangle: 'a' | 'b'): number => {
    const ref = transitionRef(lane[cell] ?? 0);
    if (ref === undefined) return BARE_LAYER;
    return ruledLayer(recordKinds[ref.record] ?? VOID_KIND, PAIR_BY_CORNERS[triangle].indexOf(ref.pair));
  };
  const trip = { overlaid: 0, ruledOverlays: 0, doubledOverlays: 0 };
  const count = (kind: number, first: number, second: number, due: number, dueSecond: number): void => {
    if (kind === VOID_KIND) return;
    if (first === BARE_LAYER && second === BARE_LAYER && due === BARE_LAYER && dueSecond === BARE_LAYER)
      return;
    trip.overlaid++;
    if (first === due && second === dueSecond) trip.ruledOverlays++;
    else if (first === due && second === due && dueSecond === BARE_LAYER) trip.doubledOverlays++;
  };
  for (let cell = 0; cell < width * height; cell++) {
    const at = cell * LAYERS_PER_CELL;
    count(
      kinds.a[cell] ?? VOID_KIND,
      storedLayer(over.a, cell, 'a'),
      storedLayer(under.a, cell, 'a'),
      ruled[at] ?? BARE_LAYER,
      ruled[at + 2] ?? BARE_LAYER,
    );
    count(
      kinds.b[cell] ?? VOID_KIND,
      storedLayer(over.b, cell, 'b'),
      storedLayer(under.b, cell, 'b'),
      ruled[at + 1] ?? BARE_LAYER,
      ruled[at + 3] ?? BARE_LAYER,
    );
  }
  return trip;
}

/** What one served document holds. */
interface ServedMap extends GroundTrip, TransitionTrip {
  readonly id: string;
  readonly shadeExceptions: number;
  readonly nodes: number;
  readonly roughnessExceptions: number;
  /** What the format's stages after the shape stage refuse the map's documents for. */
  readonly refusals: readonly string[];
  /** The documents a save writes after the map opened in the editor with nothing edited. */
  readonly savedDocuments: readonly string[];
}
const MAIN_DOCUMENTS: readonly DocumentRef[] = [
  { subMap: null, document: 'meta' },
  ...(['terrain', 'script', 'texts', 'briefing'] as const).map((document) => ({ subMap: null, document })),
];
const SAVED = { release: '0.9.0', at: '2026-01-01T00:00:00Z' };

/** The names of the content under test, which the format's content stage reads. */
function contentNamesUnderTest(): MapContentNames {
  const names = mapContentNamesOf(rawIrUnderTest() as ContentIr);
  if (names === null) throw new Error('the content under test holds no ground rows');
  return names;
}

/**
 * Map `id` whole, as its served documents make it: what the format's stages
 * after the shape stage refuse it for, and the documents a save writes after it opened in the editor
 * with nothing edited, every document a candidate. `text` is the served terrain document.
 */
function wholeMap(
  id: string,
  text: string,
  terrain: DecodedTerrain,
  names: MapContentNames,
): Pick<ServedMap, 'refusals' | 'savedDocuments'> {
  const { files, meta, texts, briefing } = servedTextDocuments(id);
  const script = servedScript(id);
  const map = { meta, main: { terrain, script: script.document, texts, briefing }, subMaps: new Map() };
  // A sub-map stands here as a map of its own, so it lists the counters its main script shares,
  // without the options, whose texts are the main map's.
  const main = mapIdOfStem(id);
  const shared =
    main === id
      ? undefined
      : servedScript(main).document.sharedCounters?.map(({ option: _, ...counter }) => counter);
  const checked =
    shared === undefined
      ? map
      : { ...map, main: { ...map.main, script: { ...script.document, sharedCounters: shared } } };
  const refusals = mapStageRefusals(checked, null, names).flatMap(({ stage, refusals: reasons }) =>
    reasons.map((refusal) => `${stage}: ${refusal.reason} at ${refusal.path.join('.')}`),
  );
  const stored = { ...files, terrain: text, script: script.text };
  // Last: the model takes the decoded lanes as its own, though it writes none of them here.
  const model = openMapModel(map);
  const save = saveDocuments(model, MAIN_DOCUMENTS, { documents: stored, subMaps: new Map() }, SAVED);
  return { refusals, savedDocuments: save.writes.map((write) => write.document) };
}

/** The materials of a content set and the ground rules over them. */
interface GroundReading {
  readonly materials: MaterialTable;
  readonly rules: GroundRules;
}

function servedMap(
  id: string,
  converted: GroundReading,
  authored: GroundReading,
  names: MapContentNames,
): ServedMap {
  const text = readFileSync(resolve(mapsDir(), `${id}.terrain.json`), 'utf8');
  const terrain = decodeTerrainDocument(JSON.parse(text));
  return {
    id,
    ...groundTrip(terrain, authored.materials, authored.rules),
    keptTriangles: groundTrip(terrain, converted.materials, converted.rules).keptTriangles,
    ...transitionTrip(terrain, authored.rules),
    shadeExceptions: terrain.shade.cells.length,
    nodes: terrain.width * terrain.height * HALF_CELLS_PER_CELL * HALF_CELLS_PER_CELL,
    roughnessExceptions: terrain.roughness.nodes.length,
    ...wholeMap(id, text, terrain, names),
  };
}

const sum = (
  maps: readonly ServedMap[],
  field: keyof Omit<ServedMap, 'id' | 'refusals' | 'savedDocuments'>,
): number => maps.reduce((total, map) => total + map[field], 0);

/** The kinds whose edge is the data pack's own: the original gives them none, so no map stores one. */
const PACK_EDGES: ReadonlySet<string | undefined> = new Set(['lava', 'water']);

/** `view` as the maps' authors had it, for the overlays and patterns they store: without the pack's own
 *  lava edge and without its seamless blocks. The material lane is inferred at conversion instead, by
 *  the whole view. */
function storedGroundView(view: GroundView): GroundView {
  return {
    ...view,
    pointTypes: view.pointTypes.filter(({ name }) => name !== 'lava'),
    patterns: view.patterns.map(({ seamless: _, ...pattern }) => pattern),
  };
}

describe.runIf(hasRealIr() && existsSync(mapsDir()))('v1 terrain documents of the content maps', () => {
  let maps: readonly ServedMap[] = [];
  beforeAll(() => {
    const view = groundViewUnderTest();
    const records = transitionRecordsUnderTest();
    const converted = { materials: materialTable(view), rules: groundRules(view, records) };
    const authoredView = storedGroundView(view);
    const authored = {
      materials: materialTable(authoredView),
      rules: groundRules(
        authoredView,
        records.filter(({ pointType }) => !PACK_EDGES.has(pointType)),
      ),
    };
    const names = contentNamesUnderTest();
    maps = mapIds().map((id) => servedMap(id, converted, authored, names));
  }, CORPUS_TIMEOUT_MS);

  it('were lifted with the conversion view the content serves beside its IR', () => {
    const served = readFileSync(resolve(contentDir(), mapConversionViewPath(IR_VERSION)), 'utf8');
    expect(MapConversionView.parse(JSON.parse(served))).toEqual(conversionViewUnderTest());
  });

  it('keep the ground material of nearly every triangle', () => {
    expect(sum(maps, 'keptTriangles') / sum(maps, 'triangles')).toBeGreaterThanOrEqual(
      MATERIAL_ROUND_TRIP_FLOOR,
    );
  });

  it('hold the pattern the editor tiles a material with on over half the tiled triangles', () => {
    expect(sum(maps, 'keptPatterns') / sum(maps, 'tiledTriangles')).toBeGreaterThanOrEqual(
      PATTERN_TILE_FLOOR,
    );
  });

  it('hold the overlays the transition rule gives on nearly every land triangle with one', () => {
    const overlaid = sum(maps, 'overlaid');
    expect(sum(maps, 'ruledOverlays') / overlaid).toBeGreaterThanOrEqual(TRANSITION_RULE_FLOOR);
    expect((sum(maps, 'ruledOverlays') + sum(maps, 'doubledOverlays')) / overlaid).toBeGreaterThanOrEqual(
      TRANSITION_RULE_DOUBLED_FLOOR,
    );
  });

  it('store no shade exception, the rule giving every cell its stored brightness', () => {
    expect(sum(maps, 'shadeExceptions')).toBe(0);
  });

  it('pass every stage of the format with their texts, briefing, meta and script', () => {
    expect(maps.flatMap(({ id, refusals }) => refusals.map((refusal) => `${id}: ${refusal}`))).toEqual([]);
  });

  it('open in the editor and save with nothing written and the revision kept', () => {
    const written = maps.filter(({ savedDocuments }) => savedDocuments.length > 0);
    expect(written.map(({ id, savedDocuments }) => `${id}: ${savedDocuments.join(', ')}`)).toEqual([]);
  });

  it('store the roughness of nearly every node by the rule, not as an exception', () => {
    expect(1 - sum(maps, 'roughnessExceptions') / sum(maps, 'nodes')).toBeGreaterThanOrEqual(
      ROUGHNESS_RULE_FLOOR,
    );
  });
});
