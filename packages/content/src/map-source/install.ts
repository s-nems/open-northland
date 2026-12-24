import type { CatalogEntry, MapsIndexEntry, SubMapId } from '@open-northland/data';
import { IR_VERSION } from '@open-northland/data/ir-version';
import {
  ASSET_MAX_BYTES,
  type Asset,
  MAP_DOCUMENT_SUFFIXES,
  MAP_FORMAT_VERSION,
  MAX_MAP_DOCUMENT_BYTES,
  type MapAssetFile,
  type MapContentNames,
  type MapDocuments,
  type MapFileSuffix,
  mapRulesFingerprint,
  placedTextDocument,
  SUB_MAP_DOCUMENTS,
  subMapDocumentSuffix,
  validateMap,
} from '@open-northland/map-format';
import type { CatalogMapAnnouncement } from '@open-northland/net-protocol';
import { apiBaseUrl } from '@open-northland/platform/api-address';
import { readMapFiles } from '../map/documents.js';
import { servedContentNames } from '../map/loader.js';
import { readBodyCapped } from '../net.js';
import { loadVerifiedMapDocuments, type VerifiedMapDocuments } from '../transfer/documents.js';
import { CATALOG_REQUEST_TIMEOUT_MS, catalogSidecarUrl, convertedMaps, fetchCatalogEntry } from './api.js';
import { mapAssetsProblem } from './asset-check.js';
import { assetFileSuffix, DOCUMENT_SUFFIXES, storedMapFetch } from './files.js';
import { INSTALLED_MAP_RECORD_VERSION, type InstallableMap, type InstalledMapRecord } from './installed.js';
import { type InstalledMapStore, installedMapStore } from './store.js';

/** Bounds one in-memory installation, including all maps and their pictures. */
const MAX_CATALOG_INSTALL_BYTES = 512 * 1024 * 1024;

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
  /** The content's names, which a map's documents are checked against; the served content's when
   *  absent. */
  readonly names?: MapContentNames;
}

function json(bytes: Uint8Array, url: string): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new CatalogInstallError('verify', `${url} is not JSON`);
  }
}

/** `bytes` as map `mapId`'s meta document, which names the sub-maps and assets to fetch next. */
function downloadedMeta(mapId: string, bytes: Uint8Array, url: string) {
  const read = placedTextDocument('meta', json(bytes, url), mapId);
  if (!read.ok) throw new CatalogInstallError('verify', `${url} does not match this build`);
  return read.document;
}

/** The content's names a map is checked against, or the install fails: no map is stored unchecked. */
async function contentNames(options: InstallOptions): Promise<MapContentNames> {
  const names = options.names ?? (await servedContentNames());
  if (names === null)
    throw new CatalogInstallError('verify', 'the game has no content to check maps against');
  return names;
}

/**
 * The downloaded documents of map `mapId` as the game's loader checks them, so a stored map never
 * fails at its start; the asset files are checked with the pictures' and recordings' own bounds.
 */
async function checkedDocuments(
  mapId: string,
  files: ReadonlyMap<MapFileSuffix, Uint8Array>,
  names: MapContentNames,
): Promise<MapDocuments> {
  const read = await readMapFiles(
    mapId,
    storedMapFetch(mapId, async (suffix) => files.get(suffix) ?? null),
    false,
  );
  const checked = validateMap(read.files, names);
  if (checked.ok) return checked.map;
  const [first] = checked.refusals;
  throw new CatalogInstallError('verify', `${mapId} is refused at ${checked.stage}: ${first?.reason ?? ''}`);
}

/**
 * The life of one map's downloads: `signal` ends them once `cancel` or `outer` does, or once `moved` was
 * not called for `CATALOG_REQUEST_TIMEOUT_MS`. A map with films takes minutes on an ordinary link, so
 * only silence ends it, not the time it takes.
 */
function downloadLife(outer: AbortSignal | undefined) {
  const own = new AbortController();
  let silence: ReturnType<typeof setTimeout> | undefined;
  return {
    signal: outer === undefined ? own.signal : AbortSignal.any([own.signal, outer]),
    moved(): void {
      if (own.signal.aborted) return;
      clearTimeout(silence);
      silence = setTimeout(
        () => own.abort(new Error('the catalogue server stopped answering')),
        CATALOG_REQUEST_TIMEOUT_MS,
      );
    },
    cancel: () => own.abort(),
    end: () => clearTimeout(silence),
  };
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
  const names = await contentNames(options);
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
    const download = downloadLife(options.signal);
    const { signal, moved } = download;
    let assets: readonly Asset[] = [];
    let subMaps: readonly SubMapId[] = [];
    /** Downloads one file and keeps it once `check` accepts it. */
    const fetchFile = async (
      suffix: MapFileSuffix,
      cap: number,
      check?: (bytes: Uint8Array, url: string) => void,
    ): Promise<void> => {
      const url = catalogSidecarUrl(options.api, irVersion, map.mapId, suffix);
      const broken = (error: unknown): never => {
        throw new CatalogInstallError('download', `${url}: ${String(error)}`);
      };
      moved();
      const response = await fetchImpl(url, { signal }).catch(broken);
      moved();
      if (!response.ok) throw new CatalogInstallError('download', `${url}: HTTP ${response.status}`);
      if (response.body === null) throw new CatalogInstallError('download', `${url} is empty`);
      const bytes = await readBodyCapped(response, cap, moved).catch(broken);
      if (bytes === null) throw new CatalogInstallError('download', `${url} exceeds the size limit`);
      downloadedBytes += bytes.byteLength;
      if (downloadedBytes > MAX_CATALOG_INSTALL_BYTES)
        throw new CatalogInstallError('download', `${entry.id} exceeds the installation size limit`);
      check?.(bytes, url);
      files.set(suffix, bytes);
      if (!signal.aborted) {
        done++;
        options.onProgress?.({ done, total });
      }
    };
    // The meta document lists the sub-maps and assets to fetch next.
    const readMeta = (bytes: Uint8Array, url: string): void => {
      const meta = downloadedMeta(map.mapId, bytes, url);
      assets = meta.assets;
      subMaps = meta.subMaps.map((subMap) => subMap.id);
      if (new Set(subMaps).size !== subMaps.length)
        throw new CatalogInstallError('verify', `${url} lists a sub-map twice`);
      total += subMaps.length * SUB_MAP_DOCUMENTS.length + assets.length;
    };
    try {
      await Promise.all(
        DOCUMENT_SUFFIXES.map((suffix) =>
          fetchFile(
            suffix,
            MAX_MAP_DOCUMENT_BYTES,
            suffix === MAP_DOCUMENT_SUFFIXES.meta ? readMeta : undefined,
          ),
        ),
      );
      // The meta document supplies the allowlist; never fetch authored URLs or paths.
      for (const subMap of subMaps) {
        signal.throwIfAborted();
        await Promise.all(
          SUB_MAP_DOCUMENTS.map((kind) =>
            fetchFile(subMapDocumentSuffix(subMap, kind), MAX_MAP_DOCUMENT_BYTES),
          ),
        );
      }
      for (const asset of assets) {
        signal.throwIfAborted();
        await fetchFile(assetFileSuffix(asset), ASSET_MAX_BYTES[asset.type]);
      }
    } catch (error) {
      // Failed installs must not leave sibling requests reporting progress into a later retry.
      download.cancel();
      throw error;
    } finally {
      download.end();
    }
    const assetFiles = new Map<string, MapAssetFile>();
    for (const asset of assets) {
      const bytes = files.get(assetFileSuffix(asset));
      if (bytes !== undefined) assetFiles.set(asset.id, { type: asset.type, bytes });
    }
    const problem = mapAssetsProblem(assets, assetFiles);
    if (problem !== null) throw new CatalogInstallError('verify', `${map.mapId} ${problem}`);
    await options.beforeVerify?.();
    const checked = await checkedDocuments(map.mapId, files, names);
    // The catalogue lists the map by its rules and its sub-maps', by id in their listed order.
    const fingerprint = mapRulesFingerprint(
      { terrain: checked.main.terrain, script: checked.main.script },
      [...checked.subMaps].map(([id, { terrain, script }]) => ({ id, terrain, script })),
    );
    if (fingerprint !== map.fingerprint)
      throw new CatalogInstallError('verify', `${map.mapId} does not match the catalogue's fingerprint`);
    installable.push({
      record: {
        version: INSTALLED_MAP_RECORD_VERSION,
        source: 'original',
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
  readonly names?: MapContentNames;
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
    ...(services.names === undefined ? {} : { names: services.names }),
  });
  // The announcement names the conversion by the rules fingerprint the catalogue lists it by.
  const record = records.find((item) => item.mapId === announced.mapId);
  if (record?.fingerprint !== announced.fingerprint) return null;
  return loadVerifiedMapDocuments(announced.mapId, store.fetchFor(record));
}
