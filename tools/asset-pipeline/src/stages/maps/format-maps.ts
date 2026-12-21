import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import type { ContentSet, MapsIndexEntry } from '@open-northland/data';
import {
  encodeTerrain,
  filmIds,
  type GroundTable,
  isEditorMapId,
  type LoweringRows,
  lowerScript,
  lowerTerrain,
  type MapContentNames,
  type MapDocuments,
  type MapFiles,
  type MapRefusal,
  type MapWarning,
  mapContentNames,
  recordingIds,
  ScriptNotLowered,
  type StageRefusals,
  storedMapOf,
  validateMap,
} from '@open-northland/map-format';
import type { ServedMapParts } from '@open-northland/map-import';
import { mapsIndexEntry } from '@open-northland/map-import/index-entry';
import { readMapZip } from '@open-northland/map-import/map-zip';
import { errorMessage } from '../../errors.js';
import { reportMissing, reportNote } from '../../report.js';
import { collectSourceFiles, DATA_FORMAT_MAPS_DIR, type SourceRoots } from '../../roots.js';
import type { MinimapTerrain } from './synth-minimap.js';

const ZIP_EXTENSION = '.zip';
/** How many of a refused map's reasons the run log names. */
const SHOWN_REFUSALS = 5;

/** A map the pack carries in the map format, checked against this run's content and ready to serve. */
export interface FormatMap {
  /** Its file in the base tree, such as `maps/format/<id>.zip`. */
  readonly source: string;
  /** Its documents, assets and minimap, as `mapFiles` writes them under `maps/`. */
  readonly served: ServedMapParts;
  /** Its `maps-index.json` row. */
  readonly index: MapsIndexEntry;
}

/** What a map the pack carries in the format is checked and listed against. */
export interface FormatMapContent {
  readonly names: MapContentNames;
  /** The rows its script lowers through, as the game's lobby lowers it. */
  readonly lowering: LoweringRows;
  /** The ground rows its terrain is lowered over for its minimap. */
  readonly grounds: GroundTable;
  readonly minimap?: (terrain: MinimapTerrain) => Promise<Uint8Array | undefined>;
}

/** The names of the content this run built, which a map the pack carries in the format is checked
 *  against. What a placed person may hold and be are the game's rules, which the app reads
 *  (`mapContentNamesOf`) and this build has no view of: the real-content start check
 *  (`packages/app/test/real-content/maps/map-start-check.test.ts`) holds every shipped map to them. */
export function formatMapNames(ir: ContentSet): MapContentNames {
  return mapContentNames(ir, null);
}

/** Why a map zip of the pack does not ship, with its file. */
export class PackMapRefused extends Error {}

/** A map zip of the pack, read and checked against this run's content. */
export interface CheckedPackMap {
  /** Its file in the base tree. */
  readonly source: string;
  /** The map id its file names and documents name. */
  readonly mapId: string;
  readonly map: MapDocuments;
  readonly assets: MapFiles['assets'];
  readonly minimap: Uint8Array | undefined;
}

/**
 * Reads every map zip under the base folder `dir`, in path order, through `read`. Fails the run naming
 * every file that does not ship and why, under `failure`.
 */
export async function readPackMaps<Read>(
  roots: SourceRoots,
  dir: string,
  failure: string,
  read: (rel: string, bytes: Uint8Array) => Promise<Read>,
): Promise<Read[]> {
  const found = await collectSourceFiles(roots, (rel) => rel.startsWith(`${dir}/`));
  const maps: Read[] = [];
  const problems: string[] = [];
  for (const { rel, path } of found) {
    try {
      maps.push(await read(rel, await readFile(path)));
    } catch (error) {
      if (!(error instanceof PackMapRefused)) throw error;
      problems.push(error.message);
    }
  }
  if (problems.length > 0) throw new Error(`${failure}:\n  ${problems.join('\n  ')}`);
  return maps;
}

/**
 * Reads every map the pack carries in the map format, in path order: each `maps/format/<id>.zip`, a
 * zip as the map editor exports it, checked by the format's own validation against `content` and
 * listed as a converted map is. Fails the run naming every file that does not ship and why.
 */
export function readFormatMaps(roots: SourceRoots, content: FormatMapContent): Promise<FormatMap[]> {
  return readPackMaps(
    roots,
    DATA_FORMAT_MAPS_DIR,
    'maps the data pack carries in the map format do not ship',
    async (rel, bytes) => {
      const checked = await checkPackMap(DATA_FORMAT_MAPS_DIR, rel, bytes, content, (mapId, refuse) => {
        if (basename(rel) !== `${mapId}${ZIP_EXTENSION}`)
          refuse(`holds map ${mapId}, so it is named ${mapId}${ZIP_EXTENSION}`);
        // The game shows a shipped map in place of an installed map of the same id: under an editor
        // map's id it would hide its author's own copy.
        if (isEditorMapId(mapId))
          refuse(`map ${mapId} has an editor map's id; a map the game ships needs a slug`);
      });
      return shippedPackMap(checked, checked.map, content.lowering);
    },
  );
}

/** A refusal of the pack's file `rel`, naming it. */
export function refuserOf(rel: string): (problem: string) => never {
  return (problem) => {
    throw new PackMapRefused(`${rel}: ${problem}`);
  };
}

/**
 * The map of the zip at base-relative `rel` under the base folder `dir`, checked against `content`:
 * `named` refuses a zip by the map id its files name before its documents are read. Throws
 * `PackMapRefused` naming the file and why.
 */
export async function checkPackMap(
  dir: string,
  rel: string,
  bytes: Uint8Array,
  content: FormatMapContent,
  named: (mapId: string, refuse: (problem: string) => never) => void,
): Promise<CheckedPackMap> {
  const refuse = refuserOf(rel);
  const name = rel.slice(dir.length + 1);
  if (name.includes('/') || !name.endsWith(ZIP_EXTENSION))
    refuse(`no map zip; the folder holds one map editor export, <map id>${ZIP_EXTENSION}, per map`);
  const zip = await readMapZip(bytes);
  if (!zip.ok) return refuse(`not read as a map's zip (${zip.refusal})`);
  const { mapId } = zip;
  named(mapId, refuse);

  const files: MapFiles = { copy: 'whole', ...storedMapOf(zip.texts), assets: zip.assets };
  const checked = validateMap(files, content.names);
  if (!checked.ok) return refuse(`map ${mapId} ${refusalText(checked)}`);
  const { map } = checked;
  if (map.meta.header.map !== mapId)
    refuse(`its file names name map ${mapId}, its documents ${map.meta.header.map}`);
  const missing = missingTerrainNames(map, content.names);
  if (missing.length > 0) refuse(`map ${mapId}'s terrain names what this pack lacks: ${missing.join(', ')}`);
  if (checked.warnings.length > 0)
    reportNote(`${rel} loads with warnings: ${warningCounts(checked.warnings)}`);

  // Each sub-map's script is lowered as the game lowers it when it starts; the main one with the row.
  const subMapIds = map.meta.subMaps.map((subMap) => subMap.id);
  for (const [id, { script, texts }] of map.subMaps) {
    const options = {
      texts: texts.texts,
      subMaps: subMapIds,
      recordings: recordingIds(map.meta.assets),
      films: filmIds(map.meta.assets),
      multiplayer: false,
      sharedCounters: map.main.script.sharedCounters ?? [],
    };
    lowered(rel, mapId, `sub-map ${id} script`, () => lowerScript(script, content.lowering, options));
  }
  const minimap = await minimapOf(rel, map, content);
  return { source: rel, mapId, map, assets: zip.assets, minimap };
}

/** `lower()`, a script that does not lower over this pack refusing `rel`. */
function lowered<Lowered>(rel: string, mapId: string, what: string, lower: () => Lowered): Lowered {
  try {
    return lower();
  } catch (error) {
    if (!(error instanceof ScriptNotLowered)) throw error;
    return refuserOf(rel)(`map ${mapId}'s ${what} does not lower over this pack: ${error.message}`);
  }
}

/** The checked `pack` map served as `map`, documents its file may have renamed, with its row. */
export function shippedPackMap(pack: CheckedPackMap, map: MapDocuments, lowering: LoweringRows): FormatMap {
  const mapId = map.meta.header.map;
  const served = servedParts(mapId, map, pack.assets, pack.minimap);
  const { main } = map;
  const index = lowered(pack.source, mapId, 'script', () =>
    mapsIndexEntry({
      provenance: { kind: 'mod', folder: pack.source },
      terrain: main.terrain,
      script: main.script,
      documents: served.documents,
      subMaps: [...map.subMaps].map(([id, scope]) => ({ id, ...scope })),
      content: lowering,
      minimap: pack.minimap !== undefined,
    }),
  );
  return { source: pack.source, served, index };
}

/**
 * The ground patterns and object types `map`'s terrains name that `names` lacks. The game loads an
 * original past them, a warning each, and leaves the name out; a converted map holds none, as each
 * build converts it again over its pack, so a map the pack carries in the format that holds one has
 * fallen behind its pack. A transition the pack lacks a conversion keeps too, so it stays a warning.
 */
function missingTerrainNames(map: MapDocuments, names: MapContentNames): string[] {
  const patterns = new Set(names.patterns);
  const objects = new Set(names.landscape);
  const scopes = [{ of: '', terrain: map.main.terrain }];
  for (const [id, { terrain }] of map.subMaps) scopes.push({ of: ` of sub-map ${id}`, terrain });
  return scopes.flatMap(({ of, terrain }) => [
    ...terrain.ground.names.filter((name) => !patterns.has(name)).map((name) => `pattern "${name}"${of}`),
    ...terrain.objects.names.filter((name) => !objects.has(name)).map((name) => `object type "${name}"${of}`),
  ]);
}

/** The minimap of `map`'s terrain, or none when the content draws none; a failure only warns, as a
 *  converted map's does. */
async function minimapOf(
  rel: string,
  map: MapDocuments,
  content: FormatMapContent,
): Promise<Uint8Array | undefined> {
  if (content.minimap === undefined) return undefined;
  try {
    return await content.minimap(lowerTerrain(map.main.terrain, content.grounds));
  } catch (error) {
    reportMissing('maps', `${rel} minimap`, `synthesis failed: ${errorMessage(error)}`);
    return undefined;
  }
}

/** What `map` serves under `maps/`: its documents as the loader read them, each asset its meta
 *  document lists, which the check found among `assets`, and its minimap. */
function servedParts(
  mapId: string,
  map: MapDocuments,
  assets: MapFiles['assets'],
  minimap: Uint8Array | undefined,
): ServedMapParts {
  const { meta, main } = map;
  return {
    id: mapId,
    terrainDocument: encodeTerrain(main.terrain),
    scriptDocument: main.script,
    documents: { meta, texts: main.texts, briefing: main.briefing },
    subMaps: new Map(
      [...map.subMaps].map(([id, scope]) => [
        id,
        {
          terrainDocument: encodeTerrain(scope.terrain),
          scriptDocument: scope.script,
          texts: scope.texts,
          briefing: scope.briefing,
        },
      ]),
    ),
    assets: new Map(
      meta.assets.flatMap(({ id }) => {
        const file = assets?.get(id);
        return file === undefined ? [] : [[id, file] as const];
      }),
    ),
    ...(minimap === undefined ? {} : { minimap }),
  };
}

/** A refused stage as the run log names it: each shown reason with its document and the path to the
 *  value within it. */
export function refusalText({ stage, refusals, omitted }: StageRefusals): string {
  const shown = refusals.slice(0, SHOWN_REFUSALS).map(findingText);
  const more = refusals.length - shown.length + omitted;
  return `is refused at the ${stage} stage: ${shown.join('; ')}${more > 0 ? `; and ${more} more` : ''}`;
}

function findingText({ reason, document, subMap, path, params }: MapRefusal): string {
  const where =
    document === null ? 'the map' : subMap === null ? document : `${document} of sub-map ${subMap}`;
  const at = path.length === 0 ? '' : ` at ${path.join('.')}`;
  const detail = Object.keys(params).length === 0 ? '' : ` ${JSON.stringify(params)}`;
  return `${reason} in ${where}${at}${detail}`;
}

/** Each warning id with how often it occurs. */
function warningCounts(warnings: readonly MapWarning[]): string {
  const counts = new Map<string, number>();
  for (const { warning } of warnings) counts.set(warning, (counts.get(warning) ?? 0) + 1);
  return [...counts].map(([warning, count]) => `${warning} x${count}`).join(', ');
}

/**
 * Fails the run naming each map the pack carries in the format whose id a converted map, base or
 * campaign, already takes; `converted` names each converted map's source folder by its id.
 */
export function assertFormatMapIdsFree(
  maps: readonly FormatMap[],
  converted: ReadonlyMap<string, string>,
): void {
  const clashes = maps.flatMap(({ source, served }) => {
    const folder = converted.get(served.id);
    return folder === undefined
      ? []
      : [`${source}: map id ${served.id} is the id of the map converted from ${folder}`];
  });
  if (clashes.length > 0) throw new Error(`map ids taken twice:\n  ${clashes.join('\n  ')}`);
}
