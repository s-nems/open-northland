import { existsSync, readFileSync } from 'node:fs';
import type { SubMapId } from '@open-northland/data';
import { CHEST_TYPE_NAMES, HALF_CELLS_PER_CELL, MIN_OBJECT_LEVEL } from '@open-northland/data';
import { type Asset, assetIdOf } from '../../src/assets.js';
import { writeMapDocument } from '../../src/canonical.js';
import { assetSuffix, MAP_DOCUMENT_SUFFIXES, subMapDocumentSuffix } from '../../src/files.js';
import type { MapDocumentKind } from '../../src/header.js';
import { MetaDocument } from '../../src/meta.js';
import { ScriptDocument } from '../../src/script/document.js';
import { decodeTerrain, encodeTerrain, NO_OVERLAY, overlayValue } from '../../src/terrain/decoded.js';
import { TerrainDocument } from '../../src/terrain/document.js';
import { encodeIndexSet, encodeLane } from '../../src/terrain/lanes.js';
import { BriefingDocument } from '../../src/texts/briefing.js';
import { TextsDocument } from '../../src/texts/document.js';
import { tintColour } from '../../src/tint.js';
import { MAP_FORMAT_VERSION } from '../../src/version.js';
import { corpusDirectories } from './committed-map.js';

/** One map's or sub-map's documents as the corpus writes them: the terrain already encoded, the rest
 *  as written by hand, which the format's schema parses before it writes them. */
export interface CorpusScope {
  readonly terrain: TerrainDocument;
  readonly script: unknown;
  readonly texts: unknown;
  readonly briefing: unknown;
}

/** A map of the corpus, its assets read from the files the corpus keeps. */
export interface CorpusMap {
  readonly id: string;
  readonly meta: unknown;
  readonly main: CorpusScope;
  readonly subMaps: ReadonlyMap<SubMapId, CorpusScope>;
  readonly assets: readonly StoredAsset[];
}

export interface StoredAsset {
  readonly id: string;
  readonly type: Asset['type'];
  readonly bytes: Uint8Array;
}

/** The asset `id` of `type` the corpus keeps for map `mapId`, read from its file in the newest corpus
 *  that holds it. Throws when none does, or the file's bytes are not the ones its id names. */
export function storedAsset(mapId: string, id: string, type: Asset['type']): StoredAsset {
  const name = `${mapId}${assetSuffix({ id, type })}`;
  const file = corpusDirectories()
    .map(([, directory]) => new URL(name, directory))
    .findLast((url) => existsSync(url));
  if (file === undefined) throw new Error(`no corpus keeps ${name}`);
  const bytes = new Uint8Array(readFileSync(file));
  if (assetIdOf(bytes) !== id) throw new Error(`${name} does not hold the bytes its id names`);
  return { id, type, bytes };
}

/** The header of a document of map `map`, of its sub-map `subMap` where one is named. */
export function headerOf(map: string) {
  return (document: MapDocumentKind, subMap?: SubMapId) => ({
    document,
    format: MAP_FORMAT_VERSION,
    map,
    ...(subMap === undefined ? {} : { subMap }),
  });
}

/** The colour the corpus tints a cell and an object with, and as a rule writes it, which tints an area. */
export const TINT = 0x675e57;
export const TINT_COLOUR = tintColour(TINT);
/** The last rows and columns of a terrain are shallows, the rest heath. */
const SHALLOWS_CELLS = 2;
/** Shades the shading rule never gives, as it gives 0 or 4 to 255, so the exceptions differ from the
 *  rule whatever the content's ground. */
const UNCOMPUTED_SHADES = [2, 3];
/** A road node's roughness the rule never gives, as it gives 1 there, or 0 without a continent. */
const UNCOMPUTED_ROAD_ROUGHNESS = 15;
const WALL_LEVEL = 100;
/** The node rows a full terrain puts its chests on, one of each contents type, clear of its other things. */
const CHEST_ROWS = [0, 1, 3];
/** The elevation of the land's top-left cell, and how much it climbs per column and per row. */
const LAND_ELEVATION = { base: 8, perColumn: 3, perRow: 2 };
const FISH_IN_SWARM = 12;

/** What a corpus terrain holds besides its ground: every lane and list filled, or only one object; and
 *  where it puts its far object, a node past the first 256 so a gap-coded set takes two bytes. */
export interface TerrainOptions {
  readonly everyLane: boolean;
  readonly farObject?: boolean;
}

/** A terrain document of `width` x `height` cells of heath with shallows in its far corner, encoded as
 *  its writer encodes it. */
export function terrainOf(
  header: ReturnType<typeof headerOf>,
  width: number,
  height: number,
  subMap: SubMapId | undefined,
  { everyLane, farObject = false }: TerrainOptions,
): TerrainDocument {
  const cells = width * height;
  const lattice = { width: width * HALF_CELLS_PER_CELL, height: height * HALF_CELLS_PER_CELL };
  const node = (hx: number, hy: number) => hy * lattice.width + hx;
  const cell = (x: number, y: number) => y * width + x;
  const cellLane = (value: (x: number, y: number) => number) =>
    encodeLane(Array.from({ length: cells }, (_, i) => value(i % width, Math.floor(i / width))));
  const shallows = (x: number, y: number) => x >= width - SHALLOWS_CELLS && y >= height - SHALLOWS_CELLS;
  const shore = { x: width - SHALLOWS_CELLS - 1, y: height - SHALLOWS_CELLS - 1 };
  const chestNodes = CHEST_ROWS.flatMap((hy) =>
    Array.from({ length: lattice.width }, (_, hx) => ({ hx, hy })),
  );
  const chests = everyLane
    ? CHEST_TYPE_NAMES.map((contents, index) => {
        const at = chestNodes[index];
        if (at === undefined) throw new Error('corpus: no node left for a chest');
        return { ...at, contents };
      })
    : [];
  const objects = everyLane
    ? [
        { at: node(2, 2), type: 0, level: 3 },
        { at: node(9, 2), type: 2, level: WALL_LEVEL, owner: 0 },
        { at: node(10, 2), type: 2, level: WALL_LEVEL, owner: 1 },
        { at: node(3, 6), type: 1, level: 1 },
        ...chests.map(({ hx, hy }) => ({ at: node(hx, hy), type: 3, level: MIN_OBJECT_LEVEL })),
      ].sort((a, b) => a.at - b.at)
    : [{ at: farObject ? node(lattice.width - 1, lattice.height - 1) : node(1, 1), type: 0, level: 2 }];
  const owned = objects.filter((object) => object.owner !== undefined);
  const roads = everyLane ? [node(4, 4), node(6, 4), node(5, 5)] : [];
  const roughRoad = node(6, 4);
  const earthRoad = node(5, 5);
  const empty = encodeIndexSet([]);
  const document = TerrainDocument.parse({
    header: header('terrain', subMap),
    width,
    height,
    materials: { names: ['heath', 'shallows'], cells: cellLane((x, y) => (shallows(x, y) ? 1 : 0)) },
    ground: {
      names: ['heath 01', 'heath 02', 'shallows 01'],
      a: cellLane((x, y) => (shallows(x, y) ? 2 : (x + y) % 2)),
      b: cellLane((x, y) => (shallows(x, y) ? 2 : 0)),
    },
    transitions: {
      names: everyLane ? ['heath shore 1', 'heath shore 2'] : ['heath shore 1'],
      layers: [
        {
          a: cellLane((x, y) => (x === shore.x && y > shore.y ? overlayValue(0, 1) : NO_OVERLAY)),
          b: cellLane((x, y) => (y === shore.y && x > shore.x ? overlayValue(0, 3) : NO_OVERLAY)),
        },
        {
          a: cellLane((x, y) =>
            everyLane && x === shore.x && y === shore.y ? overlayValue(1, 2) : NO_OVERLAY,
          ),
          b: cellLane(() => NO_OVERLAY),
        },
      ],
    },
    elevation: cellLane((x, y) =>
      shallows(x, y) ? 0 : LAND_ELEVATION.base + x * LAND_ELEVATION.perColumn + y * LAND_ELEVATION.perRow,
    ),
    ...(everyLane ? { tints: { cells: encodeIndexSet([cell(1, 1)]), values: encodeLane([TINT]) } } : {}),
    shade: everyLane
      ? { cells: encodeIndexSet([cell(2, 1), cell(3, 2)]), values: encodeLane(UNCOMPUTED_SHADES) }
      : { cells: empty, values: encodeLane([]) },
    roughness: everyLane
      ? { nodes: encodeIndexSet([roughRoad]), values: encodeLane([UNCOMPUTED_ROAD_ROUGHNESS]) }
      : { nodes: empty, values: encodeLane([]) },
    roads: everyLane
      ? {
          nodes: encodeIndexSet(roads),
          kinds: {
            names: ['overlay road earth'],
            nodes: encodeIndexSet([earthRoad]),
            values: encodeLane([0]),
          },
        }
      : { nodes: encodeIndexSet(roads) },
    objects: {
      names: everyLane ? ['birch', 'boulder', 'palisade', 'coffer'] : ['birch'],
      nodes: encodeIndexSet(objects.map((object) => object.at)),
      types: encodeLane(objects.map((object) => object.type)),
      levels: encodeLane(objects.map((object) => object.level)),
      owners: {
        nodes: encodeIndexSet(owned.map((object) => object.at)),
        seats: encodeLane(owned.map((object) => object.owner ?? 0)),
      },
      // The first object tinted with the cells' tint and marked infinite, on the every-lane map alone.
      ...(everyLane && objects[0] !== undefined
        ? {
            tints: { nodes: encodeIndexSet([objects[0].at]), values: encodeLane([TINT]) },
            infinite: encodeIndexSet([objects[0].at]),
          }
        : {}),
      chests,
    },
    fish: everyLane
      ? [{ hx: lattice.width - SHALLOWS_CELLS, hy: lattice.height - SHALLOWS_CELLS, count: FISH_IN_SWARM }]
      : [],
    picks: { transitions: everyLane ? encodeIndexSet([cell(shore.x, shore.y)]) : empty },
  });
  return encodeTerrain(decodeTerrain(document));
}

/** The writer of each document of a scope, in the format's canonical form. */
const SCOPE_WRITERS: { readonly [Kind in keyof CorpusScope]: (scope: CorpusScope) => string } = {
  terrain: (scope) => writeMapDocument(TerrainDocument, scope.terrain),
  script: (scope) => writeMapDocument(ScriptDocument, ScriptDocument.parse(scope.script)),
  texts: (scope) => writeMapDocument(TextsDocument, TextsDocument.parse(scope.texts)),
  briefing: (scope) => writeMapDocument(BriefingDocument, BriefingDocument.parse(scope.briefing)),
};

/** Every file of `map` by its name, documents as text in canonical form and assets as bytes. */
export function corpusFiles(map: CorpusMap): Map<string, string | Uint8Array> {
  const files = new Map<string, string | Uint8Array>();
  const put = (suffix: string, content: string | Uint8Array) => files.set(`${map.id}${suffix}`, content);
  put(MAP_DOCUMENT_SUFFIXES.meta, writeMapDocument(MetaDocument, MetaDocument.parse(map.meta)));
  for (const kind of Object.keys(SCOPE_WRITERS) as (keyof CorpusScope)[]) {
    put(MAP_DOCUMENT_SUFFIXES[kind], SCOPE_WRITERS[kind](map.main));
    for (const [id, scope] of map.subMaps) put(subMapDocumentSuffix(id, kind), SCOPE_WRITERS[kind](scope));
  }
  for (const asset of map.assets) put(assetSuffix(asset), asset.bytes);
  return files;
}

/** The side of a small corpus map, in cells. */
const SMALL_SIDE = 4;

/** A small map's or sub-map's documents: one human seat with one person, one folder without rules, no
 *  texts and no pages; `script` adds to the script document or replaces its fields. */
export function smallScope(
  header: ReturnType<typeof headerOf>,
  subMap: SubMapId | undefined,
  script: Readonly<Record<string, unknown>> = {},
): CorpusScope {
  return {
    terrain: terrainOf(header, SMALL_SIDE, SMALL_SIDE, subMap, { everyLane: false }),
    script: {
      header: header('script', subMap),
      seats: [{ seat: 0, control: 'human', tribe: 'fjordfolk', color: 'blue' }],
      victory: [],
      relations: [],
      relationFlags: [],
      start: { papers: [], bans: [], weather: [] },
      places: [],
      groups: [],
      signals: [],
      tributes: [],
      folders: [{ id: 'f1', rules: [] }],
      computer: [],
      units: [{ id: 'u1', kind: 'person', hx: 2, hy: 2, seat: 0, profession: 'porter' }],
      families: [],
      ...script,
    },
    texts: { header: header('texts', subMap), texts: {} },
    briefing: { header: header('briefing', subMap), pages: [] },
  };
}

/** The rule lines the corpus writes by hand, so a new kind, field or name waits for a line that holds
 *  it: every kind with every field filled, and every kind with every field unfilled. */
export function corpusLines(): {
  readonly everyKind: readonly unknown[];
  readonly unfilled: { readonly conditions: readonly unknown[]; readonly actions: readonly unknown[] };
} {
  return JSON.parse(readFileSync(new URL('../fixtures/corpus-lines.json', import.meta.url), 'utf8'));
}
