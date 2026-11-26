import type { CatalogEntry, MapsIndexEntry } from '@open-northland/data';
import { IR_VERSION } from '@open-northland/data/ir-version';
import {
  ASSET_MAX_BYTES,
  type Asset,
  assetRefusals,
  BriefingDocument,
  type DocumentPlace,
  decodeTerrain,
  MAP_DOCUMENT_SUFFIXES,
  MAP_DOCUMENTS,
  MAP_FORMAT_VERSION,
  MAX_MAP_DOCUMENT_BYTES,
  type MapAssetFile,
  type MapFileSuffix,
  type MapFiles,
  mapRulesFingerprint,
  type PlacedDocument,
  placedDocument,
  placedTextDocument,
  ScriptDocument,
  StringsDocument,
  SUB_MAP_DOCUMENTS,
  type SubMapDocumentKind,
  type SubMapId,
  sizeRefusals,
  subMapDocumentSuffix,
  TEXT_DOCUMENT_KINDS,
  TerrainDocument,
  type TextDocumentKind,
  type TextDocuments,
} from '@open-northland/data/map-format';
import type { CatalogMapAnnouncement } from '@open-northland/net-protocol';
import { readBodyCapped } from '../net.js';
import {
  loadVerifiedMapDocuments,
  readVerifiedMapDocuments,
  type VerifiedMapDocuments,
  verifyMapDocuments,
} from '../transfer/documents.js';
import {
  apiBaseUrl,
  catalogRequestSignal,
  catalogSidecarUrl,
  convertedMaps,
  fetchCatalogEntry,
} from './api.js';
import { assetFileSuffix, DOCUMENT_SUFFIXES } from './files.js';
import { INSTALLED_MAP_RECORD_VERSION, type InstallableMap, type InstalledMapRecord } from './installed.js';
import { boundedMapPicture } from './picture.js';
import { boundedMapRecording } from './recording.js';
import { type InstalledMapStore, installedMapStore } from './store.js';

/** Bounds one in-memory installation, including all maps and their pictures. */
const MAX_CATALOG_INSTALL_BYTES = 512 * 1024 * 1024;

const HTTP_NOT_FOUND = 404;

/** The documents checked by their schemas, by suffix; the terrains and scripts are checked by the
 *  rules fingerprint. */
const CHECKED_DOCUMENTS: ReadonlyMap<MapFileSuffix, TextDocumentKind> = new Map(
  TEXT_DOCUMENT_KINDS.map((kind) => [MAP_DOCUMENT_SUFFIXES[kind], kind]),
);

export type CatalogInstallFailure = 'notConverted' | 'otherVersion' | 'download' | 'verify';

export class CatalogInstallError extends Error {
  constructor(
    readonly failure: CatalogInstallFailure,
    message: string,
  ) {
    super(message);
  }
}

/** Files fetched so far out of every sidecar the entry's maps may have. */
export interface InstallProgress {
  readonly done: number;
  readonly total: number;
}

export interface InstallOptions {
  readonly api: string;
  readonly store: InstalledMapStore;
  readonly fetchImpl?: typeof fetch;
  readonly irVersion?: number;
  readonly onProgress?: (progress: InstallProgress) => void;
  readonly signal?: AbortSignal;
  readonly now?: () => number;
  /** Runs before each downloaded map's verify, which blocks the page; a notice paints there first. */
  readonly beforeVerify?: () => Promise<void>;
}

function json(bytes: Uint8Array, url: string): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new CatalogInstallError('verify', `${url} is not JSON`);
  }
}

/** `bytes` as map `mapId`'s `kind` document, checked the way the loaders will read it, so a stored map
 *  never fails at boot. */
function checkedDocument<K extends TextDocumentKind>(
  mapId: string,
  kind: K,
  bytes: Uint8Array,
  url: string,
): TextDocuments[K] {
  const read = placedTextDocument(kind, json(bytes, url), mapId);
  if (!read.ok) throw new CatalogInstallError('verify', `${url} does not match this build`);
  return read.document;
}

function placedSubMapDocument(
  kind: SubMapDocumentKind,
  raw: unknown,
  place: DocumentPlace,
): PlacedDocument<unknown> {
  switch (kind) {
    case 'terrain': {
      const read = placedDocument(TerrainDocument, raw, place);
      if (!read.ok) return read;
      // A lane the format refuses fails the install rather than the sub-map's start.
      try {
        decodeTerrain(read.document);
      } catch (error) {
        return { ok: false, problem: String(error) };
      }
      return read;
    }
    case 'script':
      return placedDocument(ScriptDocument, raw, place);
    case 'strings':
      return placedDocument(StringsDocument, raw, place);
    case 'briefing':
      return placedDocument(BriefingDocument, raw, place);
  }
}

/** `bytes` as the `kind` document of sub-map `subMap` of map `mapId`, checked as the main map's are. */
function checkSubMapDocument(
  mapId: string,
  subMap: SubMapId,
  kind: SubMapDocumentKind,
  bytes: Uint8Array,
  url: string,
): void {
  const read = placedSubMapDocument(kind, json(bytes, url), { document: kind, map: mapId, subMap });
  if (!read.ok) throw new CatalogInstallError('verify', `${url} does not match this build`);
}

/** The rules of sub-map `subMap` as the downloaded files hold them, which `checkSubMapDocument`
 *  checked. */
function downloadedSubMap(files: ReadonlyMap<MapFileSuffix, Uint8Array>, mapId: string, subMap: SubMapId) {
  const read = (kind: 'terrain' | 'script'): unknown => {
    const bytes = files.get(subMapDocumentSuffix(subMap, kind));
    if (bytes === undefined) throw new Error(`sub-map ${subMap} has no ${kind}`);
    return json(bytes, mapId);
  };
  return {
    id: subMap,
    terrain: decodeTerrain(TerrainDocument.parse(read('terrain'))),
    script: ScriptDocument.parse(read('script')),
  };
}

/** The documents downloaded for one map, as the format's size stage reads them. */
function downloadedDocuments(
  files: ReadonlyMap<MapFileSuffix, Uint8Array>,
  subMaps: readonly SubMapId[],
): MapFiles {
  const decoder = new TextDecoder();
  const text = (suffix: MapFileSuffix): string | undefined => {
    const bytes = files.get(suffix);
    return bytes === undefined ? undefined : decoder.decode(bytes);
  };
  return {
    copy: 'whole',
    documents: Object.fromEntries(MAP_DOCUMENTS.map((kind) => [kind, text(MAP_DOCUMENT_SUFFIXES[kind])])),
    subMaps: new Map(
      subMaps.map((subMap) => [
        subMap,
        Object.fromEntries(SUB_MAP_DOCUMENTS.map((kind) => [kind, text(subMapDocumentSuffix(subMap, kind))])),
      ]),
    ),
    assets: null,
  };
}

/** Checks the downloaded assets against the meta document that lists them, as a map's asset stage does,
 *  every picture's dimensions before a browser decodes it, and every recording's length before the
 *  narration decodes it whole. */
function checkAssets(
  mapId: string,
  assets: readonly Asset[],
  files: ReadonlyMap<string, MapAssetFile>,
): void {
  const refused = assetRefusals(assets, files);
  if (!refused.empty) throw new CatalogInstallError('verify', `${mapId} assets do not match their listing`);
  for (const { type, bytes } of files.values()) {
    if (type === 'image/png' && !boundedMapPicture(bytes))
      throw new CatalogInstallError('verify', `${mapId} holds a picture that is not a bounded PNG`);
    if (type === 'audio/ogg' && !boundedMapRecording(bytes))
      throw new CatalogInstallError('verify', `${mapId} holds a recording that is not a bounded Ogg Opus`);
  }
}

/** The catalogue map's listing row as the game lists it: its own id and the catalogue provenance. */
function installedIndex(entry: CatalogEntry, mapId: string, index: MapsIndexEntry): MapsIndexEntry {
  const folder = index.provenance?.folder ?? entry.id;
  return { ...index, id: mapId, provenance: { kind: 'catalog', folder } };
}

/**
 * Downloads every map of a converted catalogue entry, checks each file against what the server
 * announced (the fingerprint, the schemas, the size caps), and stores the entry as one install. A
 * map takes the documents of the sub-maps its meta document lists; a campaign installs its maps
 * together.
 */
export async function installCatalogEntry(
  entry: CatalogEntry,
  options: InstallOptions,
): Promise<readonly InstalledMapRecord[]> {
  options.signal?.throwIfAborted();
  const irVersion = options.irVersion ?? IR_VERSION;
  const fetchImpl = options.fetchImpl ?? fetch;
  if (entry.conversion?.verdict !== 'ok')
    throw new CatalogInstallError('notConverted', `${entry.id} has no converted maps`);
  if (entry.conversion.irVersion !== irVersion)
    throw new CatalogInstallError('otherVersion', `${entry.id} was converted for another game version`);
  const maps = convertedMaps(entry);
  let total = maps.length * DOCUMENT_SUFFIXES.length;
  let done = 0;
  let downloadedBytes = 0;
  options.onProgress?.({ done, total });
  const installedAt = (options.now ?? Date.now)();
  const installable: InstallableMap[] = [];
  for (const map of maps) {
    const files = new Map<MapFileSuffix, Uint8Array>();
    const download = new AbortController();
    const signal = catalogRequestSignal(
      options.signal === undefined ? download.signal : AbortSignal.any([download.signal, options.signal]),
    );
    let assets: readonly Asset[] = [];
    let subMaps: readonly SubMapId[] = [];
    /** Downloads one file and keeps it once `check` accepts it. */
    const fetchFile = async (
      suffix: MapFileSuffix,
      cap: number,
      check?: (bytes: Uint8Array, url: string) => void,
    ): Promise<void> => {
      const url = catalogSidecarUrl(options.api, irVersion, map.mapId, suffix);
      let response: Response;
      try {
        response = await fetchImpl(url, { signal });
      } catch (error) {
        throw new CatalogInstallError('download', `${url}: ${String(error)}`);
      }
      if (response.status === HTTP_NOT_FOUND && suffix === MAP_DOCUMENT_SUFFIXES.script) {
        await response.body?.cancel();
      } else {
        if (!response.ok) throw new CatalogInstallError('download', `${url}: HTTP ${response.status}`);
        if (response.body === null) throw new CatalogInstallError('download', `${url} is empty`);
        const bytes = await readBodyCapped(response, cap);
        if (bytes === null) throw new CatalogInstallError('download', `${url} exceeds the size limit`);
        downloadedBytes += bytes.byteLength;
        if (downloadedBytes > MAX_CATALOG_INSTALL_BYTES)
          throw new CatalogInstallError('download', `${entry.id} exceeds the installation size limit`);
        check?.(bytes, url);
        files.set(suffix, bytes);
      }
      if (!signal.aborted) {
        done++;
        options.onProgress?.({ done, total });
      }
    };
    const checkMainDocument =
      (suffix: MapFileSuffix) =>
      (bytes: Uint8Array, url: string): void => {
        const kind = CHECKED_DOCUMENTS.get(suffix);
        if (kind === 'meta') {
          // The meta document lists the sub-maps and assets to fetch next.
          const meta = checkedDocument(map.mapId, kind, bytes, url);
          assets = meta.assets;
          subMaps = meta.subMaps.map((subMap) => subMap.id);
          if (new Set(subMaps).size !== subMaps.length)
            throw new CatalogInstallError('verify', `${url} lists a sub-map twice`);
          total += subMaps.length * SUB_MAP_DOCUMENTS.length + assets.length;
        } else if (kind !== undefined) {
          checkedDocument(map.mapId, kind, bytes, url);
        }
      };
    try {
      await Promise.all(
        DOCUMENT_SUFFIXES.map((suffix) =>
          fetchFile(suffix, MAX_MAP_DOCUMENT_BYTES, checkMainDocument(suffix)),
        ),
      );
      // The meta document supplies the allowlist; never fetch authored URLs or paths.
      for (const subMap of subMaps) {
        signal.throwIfAborted();
        await Promise.all(
          SUB_MAP_DOCUMENTS.map((kind) =>
            fetchFile(subMapDocumentSuffix(subMap, kind), MAX_MAP_DOCUMENT_BYTES, (bytes, url) =>
              checkSubMapDocument(map.mapId, subMap, kind, bytes, url),
            ),
          ),
        );
      }
      if (!sizeRefusals(downloadedDocuments(files, subMaps)).empty)
        throw new CatalogInstallError('verify', `${map.mapId} documents exceed their size limit together`);
      for (const asset of assets) {
        signal.throwIfAborted();
        await fetchFile(assetFileSuffix(asset), ASSET_MAX_BYTES[asset.type]);
      }
    } catch (error) {
      // Failed installs must not leave sibling requests reporting progress into a later retry.
      download.abort();
      throw error;
    }
    const assetFiles = new Map<string, MapAssetFile>();
    for (const asset of assets) {
      const bytes = files.get(assetFileSuffix(asset));
      if (bytes !== undefined) assetFiles.set(asset.id, { type: asset.type, bytes });
    }
    checkAssets(map.mapId, assets, assetFiles);
    const terrain = files.get(MAP_DOCUMENT_SUFFIXES.terrain);
    if (terrain === undefined) throw new CatalogInstallError('download', `${map.mapId} has no terrain`);
    const script = files.get(MAP_DOCUMENT_SUFFIXES.script);
    await options.beforeVerify?.();
    let fingerprint: string;
    try {
      const verified = verifyMapDocuments(
        map.mapId,
        json(terrain, map.mapId),
        script === undefined ? null : json(script, map.mapId),
      );
      // The catalogue lists the map by its rules and its sub-maps', by id in their listed order.
      const main = readVerifiedMapDocuments(verified);
      fingerprint = mapRulesFingerprint(
        { terrain: decodeTerrain(main.map), script: main.script },
        subMaps.map((subMap) => downloadedSubMap(files, map.mapId, subMap)),
      );
    } catch (error) {
      throw new CatalogInstallError('verify', `${map.mapId}: ${String(error)}`);
    }
    if (fingerprint !== map.fingerprint)
      throw new CatalogInstallError('verify', `${map.mapId} does not match the catalogue's fingerprint`);
    installable.push({
      record: {
        version: INSTALLED_MAP_RECORD_VERSION,
        revision: crypto.randomUUID(),
        mapId: map.mapId,
        entryId: entry.id,
        fingerprint,
        irVersion,
        mapFormat: MAP_FORMAT_VERSION,
        languages: map.languages,
        index: installedIndex(entry, map.mapId, map.index),
        installedAt,
        size: [...files.values()].reduce((sum, bytes) => sum + bytes.byteLength, 0),
        suffixes: [...files.keys()],
      },
      files,
    });
  }
  options.signal?.throwIfAborted();
  await options.store.install(entry.id, installable);
  return installable.map((map) => map.record);
}

export interface AnnouncedMapServices {
  readonly signal?: AbortSignal;
  readonly api?: string;
  readonly store?: InstalledMapStore | null;
  readonly fetchImpl?: typeof fetch;
  readonly irVersion?: number;
  readonly beforeVerify?: () => Promise<void>;
}

/**
 * A room's catalogue map fetched from the catalogue server, or null when this build or the server cannot
 * supply the exact conversion the creator announced; the caller then asks the creator through the relay.
 */
export async function installAnnouncedCatalogMap(
  announced: CatalogMapAnnouncement,
  services: AnnouncedMapServices = {},
): Promise<VerifiedMapDocuments | null> {
  const irVersion = services.irVersion ?? IR_VERSION;
  const store = services.store === undefined ? installedMapStore() : services.store;
  if (store === null || announced.irVersion !== irVersion) return null;
  const api = services.api ?? apiBaseUrl();
  const fetchImpl = services.fetchImpl ?? fetch;
  const entry = await fetchCatalogEntry(api, announced.entryId, fetchImpl, services.signal);
  const listed =
    entry === null ? undefined : convertedMaps(entry).find((map) => map.mapId === announced.mapId);
  if (entry === null || listed?.fingerprint !== announced.fingerprint) return null;
  const records = await installCatalogEntry(entry, {
    api,
    store,
    fetchImpl,
    irVersion,
    ...(services.signal === undefined ? {} : { signal: services.signal }),
    ...(services.beforeVerify === undefined ? {} : { beforeVerify: services.beforeVerify }),
  });
  // The announcement names the conversion by the rules fingerprint the catalogue lists it by.
  const record = records.find((item) => item.mapId === announced.mapId);
  if (record?.fingerprint !== announced.fingerprint) return null;
  return loadVerifiedMapDocuments(announced.mapId, store.fetchFor(record));
}
