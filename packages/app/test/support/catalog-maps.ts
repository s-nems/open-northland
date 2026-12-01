import { type CatalogEntry, catalogBrowseEntry } from '@open-northland/data';
import { IR_VERSION } from '@open-northland/data/ir-version';
import {
  type BriefingDocument,
  isMapFileSuffix,
  MAP_FORMAT_VERSION,
  MAX_LABEL_CHARS,
  MAX_LONG_LIST_ENTRIES,
  type MapContentNames,
  type MetaDocument,
  ScriptDocument,
  type StringsDocument,
} from '@open-northland/data/map-format';
import type { LocalMapInput } from '../../src/content/local-import/input.js';
import { localSourceRecord } from '../../src/content/local-import/source.js';
import type { InstalledMapStorage } from '../../src/content/map-source/index.js';
import type { MapWrite } from '../../src/content/map-source/store.js';
import { servedFingerprint, tinyTerrainDocument } from './world-maps.js';

/** A one-cell map's terrain document as served, which the loaders and `verifyMapDocuments` accept. */
export const TINY_MAP = tinyTerrainDocument();

export const TINY_FINGERPRINT = servedFingerprint(TINY_MAP, null);
export const API = 'https://api.test';
/** An asset id a listing row names its menu picture by. */
export const MENU_PICTURE = '0123456789abcdef';

/** The meta document of a converted map titled by its id, with `fields` over it. */
export function metaDocument(mapId: string, fields: Partial<MetaDocument> = {}): MetaDocument {
  return {
    header: { document: 'meta', format: MAP_FORMAT_VERSION, map: mapId },
    identity: { id: mapId, revision: 1 },
    title: { pol: mapId },
    language: 'pol',
    kind: 'scenario',
    ending: { choice: 'ownRules' },
    origin: { kind: 'original' },
    listing: { types: [] },
    subMaps: [],
    assets: [],
    intended: [],
    ...fields,
  };
}

/** The strings document of a map holding `texts`. */
export function stringsDocument(mapId: string, texts: StringsDocument['texts'] = {}): StringsDocument {
  return { header: { document: 'strings', format: MAP_FORMAT_VERSION, map: mapId }, texts };
}

/** The briefing document of a map holding `pages`. */
export function briefingDocument(mapId: string, pages: BriefingDocument['pages'] = []): BriefingDocument {
  return { header: { document: 'briefing', format: MAP_FORMAT_VERSION, map: mapId }, pages };
}

/** The script document of a map without a seat, a unit or a rule, with `fields` over it. */
export function scriptDocument(mapId: string, fields: Partial<ScriptDocument> = {}): ScriptDocument {
  return ScriptDocument.parse({
    header: { document: 'script', format: MAP_FORMAT_VERSION, map: mapId },
    seats: [],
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
    modules: {},
    units: [],
    families: [],
    ...fields,
  });
}

/** The script document of a map whose labels hold `words`, cut over its places, its groups and its
 *  units in turn: the bulk of a large document. Throws for more words than those labels hold. */
export function wordyScriptDocument(mapId: string, words: string): ScriptDocument {
  const labels: string[] = [];
  for (let at = 0; at < words.length; at += MAX_LABEL_CHARS)
    labels.push(words.slice(at, at + MAX_LABEL_CHARS));
  const [places = [], groups = [], units = [], ...rest] = Array.from(
    { length: Math.ceil(labels.length / MAX_LONG_LIST_ENTRIES) },
    (_, list) => labels.slice(list * MAX_LONG_LIST_ENTRIES, (list + 1) * MAX_LONG_LIST_ENTRIES),
  );
  if (rest.length > 0) throw new Error('more words than the labels of a script hold');
  return scriptDocument(mapId, {
    places: places.map((label, at) => ({ id: `p${at + 1}`, kind: 'point', hx: 0, hy: 0, label })),
    groups: groups.map((label, at) => ({ id: `g${at + 1}`, kind: 'vehicles', number: at + 1, label })),
    units: units.map((label, at) => ({ id: `u${at + 1}`, kind: 'signpost', label, hx: 0, hy: 0, seat: 0 })),
  });
}

/** The tiny terrain as map `mapId`'s own. */
export function tinyMapOf(mapId: string): typeof TINY_MAP {
  return { ...TINY_MAP, header: { ...TINY_MAP.header, map: mapId } };
}

/** What the catalogue lists a map with nothing in it by: the tiny terrain and an empty script, whose
 *  headers the fingerprint leaves out. */
export const TINY_CATALOG_FINGERPRINT = servedFingerprint(TINY_MAP, scriptDocument('tiny'));

/** The names a catalogue map's documents are checked against, which a converted map's warnings read. */
export const CATALOG_CONTENT_NAMES: MapContentNames = {
  tribes: [],
  species: [],
  jobs: [],
  goods: [],
  vehicles: [],
  buildings: [],
  experienceTracks: [],
  palettes: [],
  houses: [],
  landscape: [],
  patterns: [],
  transitions: [],
  materials: [],
  equipment: { goods: [], holders: [] },
  bodies: [],
};

/** The documents of a map with nothing in them, as the catalogue serves them. */
function emptyDocuments(mapId: string): Record<string, unknown> {
  return {
    [`${mapId}.json`]: tinyMapOf(mapId),
    [`${mapId}.script.json`]: scriptDocument(mapId),
    [`${mapId}.meta.json`]: metaDocument(mapId),
    [`${mapId}.strings.json`]: stringsDocument(mapId),
    [`${mapId}.briefing.json`]: briefingDocument(mapId),
  };
}

/** A converted catalogue entry over `mapIds`, each map the tiny map unless `fingerprint` says otherwise. */
export function catalogEntry(
  id: string,
  mapIds: readonly string[] = [id],
  overrides: Partial<CatalogEntry> = {},
): CatalogEntry {
  return {
    id,
    source: { documentId: `doc-${id}`, id: 1, page: `https://culturesnation.test/maps/${id}` },
    title: id,
    shortDescription: '',
    fullDescription: '',
    author: 'Ania',
    kind: 'multi',
    series: false,
    categoryLabel: 'Mapy multiplayer',
    publishedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    downloadCount: 0,
    likeCount: 0,
    file: { kind: 'archive' },
    conversion: {
      verdict: 'ok',
      irVersion: IR_VERSION,
      maps: mapIds.map((mapId, i) => ({
        mapId,
        folder: mapId,
        fingerprint: TINY_CATALOG_FINGERPRINT,
        languages: ['pol'],
        cells: { width: TINY_MAP.width, height: TINY_MAP.height },
        index: {
          id: mapId,
          fingerprint: TINY_CATALOG_FINGERPRINT,
          minimap: false,
          ...(i === 0 ? {} : { campaign: { campaignId: 7, missionId: i } }),
        },
      })),
    },
    ...overrides,
  };
}

/** The catalogue server for `entries`: each map's tiny terrain and empty text documents, `files` over
 *  them by file name (bytes served raw, anything else as JSON), and 404 for the rest. */
export function catalogServer(
  entries: readonly CatalogEntry[],
  files: Record<string, unknown> = {},
): typeof fetch {
  return async (input) => {
    const url = new URL(String(input));
    if (url.origin !== API) return new Response(null, { status: 404 });
    if (url.pathname === '/v1/catalog') return Response.json(entries.map(catalogBrowseEntry));
    const entry = entries.find((item) => url.pathname === `/v1/maps/${item.id}`);
    if (entry !== undefined) return Response.json(entry);
    const sidecar = url.pathname.match(/^\/v1\/content\/(\d+)\/(\d+)\/maps\/(.+)$/);
    if (sidecar !== null && sidecar[2] === String(MAP_FORMAT_VERSION)) {
      const [, version, , file = ''] = sidecar;
      const served = entries.flatMap((item) =>
        item.conversion?.verdict === 'ok' && String(item.conversion.irVersion) === version
          ? item.conversion.maps.map((map) => emptyDocuments(map.mapId))
          : [],
      );
      const body = Object.hasOwn(files, file)
        ? files[file]
        : served.find((documents) => Object.hasOwn(documents, file))?.[file];
      if (body instanceof Uint8Array) return new Response(new Uint8Array(body));
      if (body !== undefined) return Response.json(body);
    }
    return new Response(null, { status: 404 });
  };
}

/** Records and files in memory, as the web store keeps them in IndexedDB, for whole maps alone: a write
 *  that keeps a stored map's files runs over `browserInstalledMapStorage` and a fake IndexedDB. */
export function memoryInstalledStorage() {
  const records = new Map<string, unknown>();
  const files = new Map<string, Uint8Array>();
  const sources = new Map<string, LocalMapInput>();
  const storage: InstalledMapStorage = {
    records: async () => [...records.values()].map((record) => structuredClone(record)),
    readSource: async (entryId) => {
      const record = localSourceRecord(records.get(`source:${entryId}`));
      const input = sources.get(entryId);
      return record === null || input === undefined ? null : structuredClone({ record, input });
    },
    readMap: async (mapId) => ({
      record: structuredClone(records.get(mapId)),
      files: new Map(
        [...files].flatMap(([key, bytes]) => {
          const suffix = key.startsWith(`${mapId}.`) ? key.slice(mapId.length) : null;
          return isMapFileSuffix(suffix) ? [[suffix, bytes.slice()] as const] : [];
        }),
      ),
    }),
    readFile: async (mapId, suffix) => files.get(`${mapId}${suffix}`) ?? null,
    fileSuffixes: async () => null,
    commit: async (drop, put: readonly MapWrite[], changes) => {
      if (put.some((map) => map.keep !== undefined)) throw new Error('The memory storage holds whole maps');
      for (const id of changes.drop) {
        sources.delete(id);
        records.delete(`source:${id}`);
      }
      if (changes.put !== undefined) {
        sources.set(changes.put.record.entryId, changes.put.input);
        records.set(`source:${changes.put.record.entryId}`, structuredClone(changes.put.record));
      }
      for (const mapId of drop) {
        records.delete(mapId);
        for (const key of [...files.keys()]) if (key.startsWith(`${mapId}.`)) files.delete(key);
      }
      for (const { record, files: bytes } of put) {
        for (const [suffix, data] of bytes) files.set(`${record.mapId}${suffix}`, data);
        records.set(record.mapId, structuredClone(record));
      }
    },
  };
  return { storage, records, files };
}
