import {
  type AssetId,
  HALF_CELLS_PER_CELL,
  type MapProvenance,
  type MapScript,
  type MapsIndexEntry,
  type SubMapId,
} from '@open-northland/data';
import type { OggOpusEncoder } from '@open-northland/formats/audio/opus';
import {
  type CifDecodeBudget,
  type CifDecodeLimits,
  type CifLine,
  decodeCifStringArray,
} from '@open-northland/formats/cif';
import type { HypertextBudget } from '@open-northland/formats/hypertext';
import {
  cifLinesToSections,
  extractStaticObjects,
  type MapStaticObjects,
  type RuleSection,
} from '@open-northland/formats/ini';
import { DecodeLimitError } from '@open-northland/formats/limit';
import {
  type BriefingDocument,
  decodeTerrain,
  listedForMultiplayer,
  type MapAssetFile,
  type ScriptDocument,
  ScriptNotLowered,
  type TerrainDocument,
  type TextsDocument,
} from '@open-northland/map-format';
import {
  additionsMeta,
  readMapAdditions,
  scriptWithModules,
  scriptWithPeople,
  terrainWithObjectEdits,
} from './additions.js';
import { cutsceneIdsOf, pageGroupsOf, type ResolvedBriefing, resolveMapBriefing } from './briefing.js';
import { sha256Hex } from './digest.js';
import { type ConvertedDocuments, liftMapDocuments } from './documents.js';
import { errorMessage, MapImportError } from './errors.js';
import { DEFAULT_ROOT_NAME, type MapFolder, mapFolderOf } from './folder.js';
import { findMapFolders, mapIdFromFolderName } from './folders.js';
import { type MapsIndexSource, mapsIndexEntry } from './index-entry.js';
import { MAP_CIF_FILE, MAP_DAT_FILE, PICTURE_PATH, STATIC_OBJECT_FILES } from './layout.js';
import { DEFAULT_IMPORT_LIMITS, type ImportLimits } from './limits.js';
import { loadMapStringTables, type MapStringTables, resolveMapMeta } from './meta.js';
import { minimapToPng } from './minimap.js';
import {
  type MapOverlayOutcome,
  type MapOverlaySource,
  overlayStringTables,
  planMapOverlays,
} from './overlays.js';
import type { EncodedPicture } from './pictures.js';
import { type LiftedScript, liftScript, type ScriptSource } from './script/lift.js';
import { liftWarnings, type ScriptLiftReport } from './script/report.js';
import { resolveMapScript } from './script/resolve.js';
import type { ConversionTables } from './tables.js';
import { type MapDatTerrainFile, mapDatRoads, mapDatToTerrain } from './terrain/index.js';
import { liftTerrain } from './terrain/lift.js';
import { scriptFileSections } from './text.js';
import type { MapTree } from './tree.js';
import { convertBriefingVoices } from './voices.js';

export type MapProvenanceKind = MapProvenance['kind'];

/** The steps one map goes through, reported in this order. */
export type ConvertStage =
  | 'terrain'
  | 'entities'
  | 'strings'
  | 'meta'
  | 'script'
  | 'briefing'
  | 'picture'
  | 'minimap';

export interface ConvertProgress {
  /** The spelled folder path of the map being converted. */
  readonly folder: string;
  /** The map's position among the tree's map folders, from 0. */
  readonly index: number;
  readonly total: number;
  readonly stage: ConvertStage;
}

export interface ConvertOptions {
  /** Shared expansion budget across the pack, including picture discovery. */
  readonly hypertextBudget?: HypertextBudget;
  readonly cifBudget?: CifDecodeBudget;
  /** Classifies each map by its spelled folder path; a plain kind applies to every map. */
  readonly provenance: MapProvenanceKind | ((folder: string) => MapProvenanceKind);
  /** The folder name a map at the tree root goes by, such as the archive's name. */
  readonly rootName?: string;
  /** The id the map is published under instead of its folder's slug, such as a campaign-scoped one. */
  readonly id?: string;
  /** Rasterizes the menu minimap from the decoded terrain; without it no minimap is produced. */
  readonly minimap?: (terrain: MapDatTerrainFile) => Promise<Uint8Array | undefined>;
  /** Rewrites the decoded string tables of map `id` before the meta, script and sidecar read them. */
  readonly correctStrings?: (id: string, tables: MapStringTables) => MapStringTables;
  /** Translation overlays, applied over the corrected string tables and to the briefing pages. */
  readonly overlays?: MapOverlaySource;
  /** The pack's bytes of a source file whose read a correction changed, by its tree path, the key
   *  corrections name it by; an overlay's basis is the shipped text. */
  readonly shippedFile?: (file: string) => Uint8Array | undefined;
  /** Corrects decoded map.cif properties using its tree path and original bytes, never its published id.
   * A refusal propagates rather than degrading the map to missing entities or script. */
  readonly correctCifLines?: (
    file: string,
    bytes: Uint8Array,
    lines: readonly CifLine[],
  ) => readonly CifLine[];
  /** Corrects the decoded terrain's landscape objects using the map.dat's tree path and original bytes,
   * before the terrain is served. A refusal propagates like a CIF correction's. */
  readonly correctObjects?: (
    file: string,
    bytes: Uint8Array,
    terrain: MapDatTerrainFile,
  ) => MapDatTerrainFile['objects'];
  /** The content tables the lifts read, built once from the conversion view (`conversionTables`). */
  readonly tables: ConversionTables;
  /** The encoder a map's recordings convert with, asked for only once a map holds one. */
  readonly opus: () => Promise<OggOpusEncoder>;
  readonly onProgress?: (progress: ConvertProgress) => void;
  /** Recoverable problems: an unreadable optional file or layer, which the map then goes without. */
  readonly onWarning?: (message: string) => void;
  /** Bounds on what the decoders build; defaults to {@link DEFAULT_IMPORT_LIMITS}. */
  readonly limits?: Pick<ImportLimits, 'cells' | 'picturePixels'> &
    Partial<
      Pick<
        ImportLimits,
        | 'totalCells'
        | 'hypertextCharacters'
        | 'totalHypertextCharacters'
        | 'cifDecodeUnits'
        | 'totalCifDecodeUnits'
      >
    >;
}

/** One converted map: the documents and pictures the content tree serves for it. */
export interface ConvertedMap {
  /** The folder's slug, the key of every file below. */
  readonly id: string;
  /** The spelled folder path inside the tree. */
  readonly folder: string;
  /** `maps/<id>.terrain.json`. */
  readonly terrainDocument: TerrainDocument;
  /** `maps/<id>.script.json`: the script and the authored units. */
  readonly scriptDocument: ScriptDocument;
  /** What the lift of the folder's script kept raw, kept as lines, left out and changed. */
  readonly scriptReport: ScriptLiftReport;
  /** `maps/<id>.meta.json`, `.texts.json` and `.briefing.json`. */
  readonly documents: ConvertedDocuments;
  /** `maps/<id>.asset-<assetId>.png` and `.ogg`: the pictures and recordings the documents name,
   *  its sub-maps' pages included. */
  readonly assets: ReadonlyMap<AssetId, MapAssetFile>;
  /** The sub-maps joined into it, in `meta.subMaps` order; empty until `joinSubMaps` joins any. */
  readonly subMaps: ReadonlyMap<SubMapId, ConvertedSubMap>;
  /** `maps/<id>.map.png`, the minimap rasterized from the terrain. */
  readonly minimap?: Uint8Array;
  /** The map's `maps-index.json` row, read off its documents. */
  readonly index: MapsIndexEntry;
  /** The `[StaticObjects]` verbs the decoder skipped because it does not know them, sorted. */
  readonly unknownStaticVerbs: readonly string[];
  /** The SHA-256 hex of the raw `map.dat`, the name its translation overlays are filed under. */
  readonly datDigest: string;
  /** What became of each language's translation overlays filed under `datDigest`, in language order. */
  readonly overlays: readonly MapOverlayOutcome[];
}

/** One joined sub-map's documents: `maps/<id>.sub-<subMapId>.terrain.json`, `.script.json`, `.texts.json`
 *  and `.briefing.json`. */
export interface ConvertedSubMap {
  readonly terrainDocument: TerrainDocument;
  readonly scriptDocument: ScriptDocument;
  readonly texts: TextsDocument;
  readonly briefing: BriefingDocument;
}

/** `subMap`'s documents with `header`'s fields laid over their headers. */
export function reheadedSubMap(
  subMap: ConvertedSubMap,
  header: { readonly map: string; readonly subMap?: SubMapId },
): ConvertedSubMap {
  const reheaded = <Doc extends ConvertedSubMap[keyof ConvertedSubMap]>(document: Doc): Doc => ({
    ...document,
    header: { ...document.header, ...header },
  });
  return {
    terrainDocument: reheaded(subMap.terrainDocument),
    scriptDocument: reheaded(subMap.scriptDocument),
    texts: reheaded(subMap.texts),
    briefing: reheaded(subMap.briefing),
  };
}

/** `map` under the id `id`: its index row and its documents' headers take the id too, its
 *  sub-maps' included. */
export function renamedMap(map: ConvertedMap, id: string): ConvertedMap {
  const { meta, texts, briefing } = map.documents;
  const own = reheadedSubMap(
    { terrainDocument: map.terrainDocument, scriptDocument: map.scriptDocument, texts, briefing },
    { map: id },
  );
  return {
    ...map,
    id,
    index: { ...map.index, id },
    terrainDocument: own.terrainDocument,
    scriptDocument: own.scriptDocument,
    documents: {
      meta: { ...meta, header: { ...meta.header, map: id } },
      texts: own.texts,
      briefing: own.briefing,
    },
    subMaps: new Map(
      [...map.subMaps].map(([subMap, documents]) => [subMap, reheadedSubMap(documents, { map: id })]),
    ),
  };
}

/** A map folder whose `map.dat` did not decode, and why. */
export interface SkippedMap {
  readonly folder: string;
  readonly message: string;
}

export interface MapTreeConversion {
  /** In spelled-path order; two folders with one slug both appear, the later one meant to win. */
  readonly maps: readonly ConvertedMap[];
  readonly skipped: readonly SkippedMap[];
}

/** Where a map sits among the tree's map folders, for progress reports. */
export interface MapPosition {
  readonly index: number;
  readonly total: number;
}

/**
 * The authored entity placements: the `map.cif`'s `StaticObjects` section, else the first plaintext
 * file that carries one. The cif's sections are returned too, since the meta and script readers fall
 * back on them.
 */
function readEntities(
  folder: MapFolder,
  onUnknownVerb: (verb: string) => void,
  cifLimits: CifDecodeLimits,
  correctCifLines: ConvertOptions['correctCifLines'],
  cifFile: string,
): { cifSections?: readonly RuleSection[]; entities?: MapStaticObjects } {
  let cifSections: readonly RuleSection[] | undefined;
  let entities: MapStaticObjects | undefined;
  const cif = folder.read([MAP_CIF_FILE]);
  if (cif !== undefined) {
    let lines: readonly CifLine[] | undefined;
    try {
      lines = decodeCifStringArray(cif, cifLimits).lines;
    } catch (err) {
      if (err instanceof DecodeLimitError) throw err;
      // Undecodable: the entity layer is skipped.
    }
    if (lines !== undefined) {
      // Corrections fail closed outside the optional-file decoder catch.
      const corrected = correctCifLines?.(cifFile, cif, lines) ?? lines;
      try {
        cifSections = cifLinesToSections(corrected);
        entities = extractStaticObjects(cifSections, onUnknownVerb);
      } catch (err) {
        if (err instanceof DecodeLimitError) throw err;
        // Keep the optional layer's existing recovery after correction validation succeeded.
      }
    }
  }
  for (const file of STATIC_OBJECT_FILES) {
    if (entities !== undefined) break;
    const bytes = folder.read([file]);
    if (bytes === undefined) continue;
    try {
      entities = extractStaticObjects(scriptFileSections(bytes), onUnknownVerb);
    } catch (err) {
      folder.warn(`${file} undecodable: ${errorMessage(err)}`);
    }
  }
  return {
    ...(cifSections === undefined ? {} : { cifSections }),
    ...(entities === undefined ? {} : { entities }),
  };
}

/**
 * The folder's script as the format's document, over a map of `cells`, with a warning for each kind
 * of loss. Throws `decode-failed` when it comes out as a document the format refuses.
 */
function liftFolderScript(
  folder: MapFolder,
  id: string,
  source: Pick<ScriptSource, 'script' | 'entities' | 'pageGroups'>,
  cells: Pick<MapDatTerrainFile, 'width' | 'height'>,
  tables: ConversionTables,
): LiftedScript {
  const lattice = { width: cells.width * HALF_CELLS_PER_CELL, height: cells.height * HALF_CELLS_PER_CELL };
  let lifted: LiftedScript;
  try {
    lifted = liftScript({ id, ...source, lattice }, tables.script);
  } catch (err) {
    throw new MapImportError('decode-failed', `${folder.rel}: ${errorMessage(err)}`);
  }
  for (const warning of liftWarnings(lifted.report)) folder.warn(warning);
  return lifted;
}

/** `document` without its lobby table, which only a map listed for multiplayer reads; `dropped` hears
 *  of one left out. */
export function withoutLobby(document: ScriptDocument, dropped: () => void = () => {}): ScriptDocument {
  if (document.lobby === undefined) return document;
  dropped();
  const { lobby: _lobby, ...rest } = document;
  return rest;
}

/** The listing row of `source`; a script its content cannot lower refuses the map as `decode-failed`. */
function listingRow(folder: MapFolder, source: MapsIndexSource): MapsIndexEntry {
  try {
    return mapsIndexEntry(source);
  } catch (err) {
    if (!(err instanceof ScriptNotLowered)) throw err;
    throw new MapImportError('decode-failed', `${folder.rel}: its script does not lower: ${err.message}`);
  }
}

/** A decoder's refusal of an over-limit header as the import's `too-large`; anything else unchanged. */
function limitFailure(err: unknown, where: string): unknown {
  return err instanceof DecodeLimitError ? new MapImportError('too-large', `${where}: ${err.message}`) : err;
}

/**
 * Converts the map in folder `key` (lower-cased, `''` for the root) of `tree`. Throws
 * `decode-failed` when its `map.dat` does not decode and `too-large` when a header declares more than
 * `options.limits`; every other file is optional and only warns.
 */
export async function convertMapFolder(
  tree: MapTree,
  key: string,
  options: ConvertOptions,
  position: MapPosition = { index: 0, total: 1 },
): Promise<ConvertedMap> {
  const rootName = options.rootName ?? DEFAULT_ROOT_NAME;
  const limits = options.limits ?? DEFAULT_IMPORT_LIMITS;
  const folder = mapFolderOf(tree, key, rootName, options.onWarning ?? (() => {}));
  const report = (stage: ConvertStage): void =>
    options.onProgress?.({ folder: folder.path, index: position.index, total: position.total, stage });
  const id = options.id ?? mapIdFromFolderName(folder.path.slice(folder.path.lastIndexOf('/') + 1));

  // A source file by its tree path, the key corrections name it by.
  const sourceFile = (name: string): string => (key === '' ? name : `${folder.path}/${name}`);

  report('terrain');
  const dat = folder.read([MAP_DAT_FILE]);
  if (dat === undefined) throw new MapImportError('decode-failed', `${folder.rel}: no ${MAP_DAT_FILE}`);
  const datDigest = await sha256Hex(dat);
  let terrain: MapDatTerrainFile;
  try {
    terrain = mapDatToTerrain(dat, (message) => folder.warn(message), limits.cells);
  } catch (err) {
    if (err instanceof DecodeLimitError) throw limitFailure(err, folder.rel);
    throw new MapImportError('decode-failed', `${folder.rel}: ${errorMessage(err)}`);
  }
  if (options.correctObjects !== undefined) {
    const { objects: _decoded, ...rest } = terrain;
    const objects = options.correctObjects(sourceFile(MAP_DAT_FILE), dat, terrain);
    terrain = objects === undefined ? rest : { ...rest, objects };
  }
  const additions = readMapAdditions(folder);
  if (additions !== undefined) terrain = terrainWithObjectEdits(folder, additions, terrain);
  let terrainDocument: TerrainDocument;
  const warn = (message: string): void => folder.warn(message);
  try {
    terrainDocument = liftTerrain(
      { id, terrain, roads: mapDatRoads(dat, warn) },
      options.tables.terrain,
      warn,
    );
  } catch (err) {
    throw new MapImportError('decode-failed', `${folder.rel}: ${errorMessage(err)}`);
  }

  report('entities');
  const unknownVerbs = new Set<string>();
  const cifLimits = {
    units: limits.cifDecodeUnits ?? DEFAULT_IMPORT_LIMITS.cifDecodeUnits,
    budget: options.cifBudget ?? {
      remaining: limits.totalCifDecodeUnits ?? DEFAULT_IMPORT_LIMITS.totalCifDecodeUnits,
    },
  };
  let authored: ReturnType<typeof readEntities>;
  let stringTables: MapStringTables;
  try {
    authored = readEntities(
      folder,
      (verb) => unknownVerbs.add(verb),
      cifLimits,
      options.correctCifLines,
      sourceFile(MAP_CIF_FILE),
    );
    report('strings');
    stringTables = loadMapStringTables(folder, cifLimits);
  } catch (err) {
    throw limitFailure(err, folder.rel);
  }
  const { shippedFile } = options;
  const overlays = planMapOverlays(
    folder,
    stringTables,
    datDigest,
    options.overlays,
    shippedFile === undefined ? undefined : (segments) => shippedFile(sourceFile(segments.join('/'))),
  );
  if (options.correctStrings !== undefined) stringTables = options.correctStrings(id, stringTables);
  stringTables = overlayStringTables(stringTables, overlays.applied);
  const { cifSections, entities } = authored;
  const unknownStaticVerbs = [...unknownVerbs].sort();
  if (unknownStaticVerbs.length > 0) {
    folder.warn(`unknown [StaticObjects] verb(s) skipped: ${unknownStaticVerbs.join(', ')}`);
  }

  report('meta');
  const provenance: MapProvenance = {
    kind: typeof options.provenance === 'function' ? options.provenance(folder.path) : options.provenance,
    folder: folder.path,
  };
  const meta = {
    ...resolveMapMeta(folder, cifSections, stringTables),
    ...(additions === undefined ? {} : additionsMeta(folder, additions, stringTables)),
    provenance,
  };

  report('script');
  let script: MapScript | undefined;
  try {
    script = resolveMapScript(folder, cifSections, stringTables);
  } catch (err) {
    // A schema-invalid script degrades that map to no roster rather than aborting the batch.
    folder.warn(`script undecodable: ${errorMessage(err)}`);
  }
  if (additions !== undefined) script = scriptWithModules(folder, additions, script, terrain, stringTables);

  report('briefing');
  const availableCharacters = Math.min(
    limits.hypertextCharacters ?? DEFAULT_IMPORT_LIMITS.hypertextCharacters,
    options.hypertextBudget?.remaining ?? Number.POSITIVE_INFINITY,
  );
  const pageBudget = { remaining: availableCharacters };
  const cutscenes = script === undefined ? [] : cutsceneIdsOf(script);
  let resolved: ResolvedBriefing | undefined;
  try {
    resolved = await resolveMapBriefing(
      folder,
      cutscenes,
      limits.picturePixels,
      pageBudget,
      overlays.applied,
    );
  } catch (err) {
    throw limitFailure(err, folder.rel);
  }

  if (options.hypertextBudget !== undefined && Number.isFinite(availableCharacters))
    options.hypertextBudget.remaining -= availableCharacters - pageBudget.remaining;
  const recordings =
    resolved === undefined
      ? new Map<string, Uint8Array>()
      : await convertBriefingVoices(folder, resolved.pages, options.opus);

  const pageGroups = resolved === undefined ? [] : pageGroupsOf(resolved.pages);
  let lifted = liftFolderScript(folder, id, { script, entities, pageGroups }, terrain, options.tables);
  if (additions !== undefined)
    lifted = scriptWithPeople(folder, additions, lifted, terrain, stringTables, options.tables.script);

  report('picture');
  let picture: EncodedPicture | undefined;
  const picturePcx = folder.read(PICTURE_PATH);
  if (picturePcx !== undefined) {
    try {
      picture = await minimapToPng(picturePcx, limits.picturePixels);
    } catch (err) {
      if (err instanceof DecodeLimitError) throw limitFailure(err, folder.rel);
      folder.warn(`minimap picture undecodable: ${errorMessage(err)}`);
    }
  }

  report('minimap');
  let minimap: Uint8Array | undefined;
  if (options.minimap !== undefined) {
    try {
      minimap = await options.minimap(terrain);
    } catch (err) {
      folder.warn(`minimap synthesis failed: ${errorMessage(err)}`);
    }
  }

  const { documents, assets } = liftMapDocuments(
    {
      mapId: id,
      meta,
      provenance,
      tables: stringTables,
      namedTexts: lifted.texts,
      pageGroups: lifted.pageGroups,
      cutscenes,
      briefing: resolved,
      recordings,
      picture,
    },
    folder,
  );
  const scriptDocument = listedForMultiplayer(documents.meta.listing.types)
    ? lifted.document
    : withoutLobby(lifted.document, () =>
        folder.warn('the lobby table of a map no multiplayer list shows is left out'),
      );
  return {
    id,
    folder: folder.path,
    terrainDocument,
    scriptDocument,
    scriptReport: lifted.report,
    documents,
    assets,
    subMaps: new Map(),
    ...(minimap === undefined ? {} : { minimap }),
    index: listingRow(folder, {
      provenance,
      terrain: decodeTerrain(terrainDocument),
      script: scriptDocument,
      documents,
      subMaps: [],
      content: options.tables.lowering,
      minimap: minimap !== undefined,
    }),
    unknownStaticVerbs,
    datDigest,
    overlays: overlays.outcomes,
  };
}

/**
 * Converts every map folder of `tree`. A folder whose map does not convert is skipped and listed; a
 * tree without a map folder throws `no-map`, one where no map converts `decode-failed`, and one
 * with a map over the decode limits `too-large`.
 */
export async function convertMapTree(tree: MapTree, options: ConvertOptions): Promise<MapTreeConversion> {
  const hypertextBudget = options.hypertextBudget ?? {
    remaining: options.limits?.totalHypertextCharacters ?? DEFAULT_IMPORT_LIMITS.totalHypertextCharacters,
  };
  const cifBudget = options.cifBudget ?? {
    remaining: options.limits?.totalCifDecodeUnits ?? DEFAULT_IMPORT_LIMITS.totalCifDecodeUnits,
  };
  const folders = findMapFolders(tree);
  if (folders.length === 0) throw new MapImportError('no-map', `no folder holds a ${MAP_DAT_FILE}`);
  const maps: ConvertedMap[] = [];
  const skipped: SkippedMap[] = [];
  const limits = options.limits ?? DEFAULT_IMPORT_LIMITS;
  let remainingCells = limits.totalCells ?? DEFAULT_IMPORT_LIMITS.totalCells;
  for (const [index, key] of folders.entries()) {
    try {
      const map = await convertMapFolder(
        tree,
        key,
        {
          ...options,
          hypertextBudget,
          cifBudget,
          limits: { ...limits, cells: Math.min(limits.cells, remainingCells) },
        },
        { index, total: folders.length },
      );
      remainingCells -= map.terrainDocument.width * map.terrainDocument.height;
      maps.push(map);
    } catch (err) {
      if (!(err instanceof MapImportError) || err.kind === 'too-large') throw err;
      const { path } = mapFolderOf(tree, key, options.rootName ?? DEFAULT_ROOT_NAME, () => {});
      skipped.push({ folder: path, message: err.message });
    }
  }
  if (maps.length === 0) {
    throw new MapImportError('decode-failed', skipped.map((s) => s.message).join('; '));
  }
  return { maps, skipped };
}
