import type { CatalogEntry, MapsIndexEntry } from '@open-northland/data';
import { IR_VERSION } from '@open-northland/data/ir-version';
import {
  ASSET_MAX_BYTES,
  type Asset,
  assetRefusals,
  BriefingDocument,
  type DocumentSchema,
  type Header,
  MAX_MAP_DOCUMENT_BYTES,
  type MapAssetFile,
  type MapDocumentKind,
  MetaDocument,
  placedDocument,
  StringsDocument,
} from '@open-northland/data/map-format';
import type { CatalogMapAnnouncement } from '@open-northland/net-protocol';
import {
  loadVerifiedMapDocuments,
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
import { assetFileSuffix, MAP_DOCUMENT_SUFFIXES, type MapFileSuffix } from './files.js';
import { INSTALLED_MAP_RECORD_VERSION, type InstallableMap, type InstalledMapRecord } from './installed.js';
import { boundedMapPicture } from './picture.js';
import { type InstalledMapStore, installedMapStore } from './store.js';

/** Bounds one in-memory installation, including all maps and their pictures. */
const MAX_CATALOG_INSTALL_BYTES = 512 * 1024 * 1024;

const TERRAIN: MapFileSuffix = '.json';
const SCRIPT: MapFileSuffix = '.script.json';
const META: MapFileSuffix = '.meta.json';
const HTTP_NOT_FOUND = 404;

/** A document a map's own schema checks before it is stored. */
interface CheckedDocument {
  readonly document: MapDocumentKind;
  readonly schema: DocumentSchema<{ readonly header: Header }>;
}

/** The documents checked by their schemas, by suffix; the terrain and script are checked by their
 *  fingerprint. */
const CHECKED_DOCUMENTS: ReadonlyMap<MapFileSuffix, CheckedDocument> = new Map([
  ['.meta.json', { document: 'meta', schema: MetaDocument }],
  ['.strings.json', { document: 'strings', schema: StringsDocument }],
  ['.briefing.json', { document: 'briefing', schema: BriefingDocument }],
]);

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

async function readCapped(response: Response, cap: number, url: string): Promise<Uint8Array> {
  if (Number(response.headers.get('content-length')) > cap)
    throw new CatalogInstallError('download', `${url} exceeds the size limit`);
  if (response.body === null) throw new CatalogInstallError('download', `${url} is empty`);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > cap) throw new CatalogInstallError('download', `${url} exceeds the size limit`);
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function json(bytes: Uint8Array, url: string): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new CatalogInstallError('verify', `${url} is not JSON`);
  }
}

/** Checks one document the way the loaders will read it, so a stored map never fails at boot. */
function checkDocument(mapId: string, suffix: MapFileSuffix, bytes: Uint8Array, url: string): void {
  const checked = CHECKED_DOCUMENTS.get(suffix);
  if (checked === undefined) return;
  const place = { document: checked.document, map: mapId, subMap: null };
  if (!placedDocument(checked.schema, json(bytes, url), place).ok)
    throw new CatalogInstallError('verify', `${url} does not match this build`);
}

/** Checks the downloaded assets against the meta document that lists them, as a map's asset stage does,
 *  and every picture's dimensions before a browser decodes it. */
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
 * campaign installs its main map with its sub maps.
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
  let total = maps.length * MAP_DOCUMENT_SUFFIXES.length;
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
    const fetchFile = async (suffix: MapFileSuffix, cap: number): Promise<void> => {
      const url = catalogSidecarUrl(options.api, irVersion, map.mapId, suffix);
      let response: Response;
      try {
        response = await fetchImpl(url, { signal });
      } catch (error) {
        throw new CatalogInstallError('download', `${url}: ${String(error)}`);
      }
      if (response.status === HTTP_NOT_FOUND && suffix === SCRIPT) {
        await response.body?.cancel();
      } else {
        if (!response.ok) throw new CatalogInstallError('download', `${url}: HTTP ${response.status}`);
        const bytes = await readCapped(response, cap, url);
        downloadedBytes += bytes.byteLength;
        if (downloadedBytes > MAX_CATALOG_INSTALL_BYTES)
          throw new CatalogInstallError('download', `${entry.id} exceeds the installation size limit`);
        checkDocument(map.mapId, suffix, bytes, url);
        if (suffix === META) {
          assets = MetaDocument.parse(json(bytes, url)).assets;
          total += assets.length;
        }
        files.set(suffix, bytes);
      }
      if (!signal.aborted) {
        done++;
        options.onProgress?.({ done, total });
      }
    };
    try {
      await Promise.all(MAP_DOCUMENT_SUFFIXES.map((suffix) => fetchFile(suffix, MAX_MAP_DOCUMENT_BYTES)));
      // The meta document supplies the allowlist; never fetch authored URLs or paths.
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
    const terrain = files.get(TERRAIN);
    if (terrain === undefined) throw new CatalogInstallError('download', `${map.mapId} has no terrain`);
    const script = files.get(SCRIPT);
    await options.beforeVerify?.();
    let fingerprint: string;
    try {
      fingerprint = verifyMapDocuments(
        map.mapId,
        json(terrain, map.mapId),
        script === undefined ? null : json(script, map.mapId),
      ).fingerprint;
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
  const record = records.find((item) => item.mapId === announced.mapId);
  if (record === undefined) return null;
  const documents = await loadVerifiedMapDocuments(announced.mapId, store.fetchFor(record));
  return documents?.fingerprint === announced.fingerprint ? documents : null;
}
