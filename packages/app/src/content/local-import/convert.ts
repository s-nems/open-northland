import { jsonFingerprint } from '@open-northland/data';
import { IR_VERSION } from '@open-northland/data/ir-version';
import type { OggOpusEncoder } from '@open-northland/formats/audio/opus';
import {
  assetSuffix,
  isMapFileSuffix,
  MAP_FORMAT_VERSION,
  type MapAssetFile,
  type MapConversionView,
  type MapFileSuffix,
  mapRulesFingerprint,
  readMapDocuments,
  storedMapOf,
  textLanguages,
} from '@open-northland/map-format';
import {
  type ConvertProgress,
  conversionTables,
  convertMapTree,
  MapImportError,
  type MapTree,
  mapFiles,
  type OpenOptions,
  openArchive,
  renamedMap,
  type ScriptLiftReport,
  treeFromFolder,
} from '@open-northland/map-import';
import { readMapZip } from '@open-northland/map-import/map-zip';
import { mapAssetsProblem } from '../map-source/asset-check.js';
import { INSTALLED_MAP_RECORD_VERSION, type InstallableMap } from '../map-source/installed.js';
import { checkedLocalInput, type LocalMapInput, localInputBytes } from './input.js';
import { LOCAL_SOURCE_VERSION, type LocalSourceRecord, type RetainedLocalSource } from './source.js';

export type LocalImportProgress =
  | { readonly phase: 'reading' | 'unpacking'; readonly done: number; readonly total: number }
  | { readonly phase: 'converting'; readonly conversion: ConvertProgress };

export interface PreparedLocalImport {
  /** The retained input a converted pack is rebuilt from; null for a map of the editor, whose documents
   *  are the map itself and which keeps no source. */
  readonly source: RetainedLocalSource | null;
  readonly maps: readonly InstallableMap[];
  /** What the lift of each map's script kept raw, left out and changed, in `maps` order. */
  readonly scriptReports: readonly ScriptLiftReport[];
  readonly warnings: readonly string[];
  readonly skipped: readonly string[];
}

export interface LocalConversionOptions {
  readonly unrarWasm?: OpenOptions['unrarWasm'];
  /** The encoder a map's recordings convert with, asked for only once a map holds one. */
  readonly opus: () => Promise<OggOpusEncoder>;
  readonly onProgress?: (progress: LocalImportProgress) => void;
  readonly previous?: LocalSourceRecord;
  readonly knownSources?: readonly LocalSourceRecord[];
  readonly installedAt: number;
  readonly irVersion?: number;
  /** The content rows the maps are lifted with. */
  readonly view: MapConversionView;
}

async function digest(bytes: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * An archive the map editor wrote, read as the map it holds: its documents and asset files, and an
 * editor record beside them. The listing row and check are made again by the store's `fresh` once
 * the content names are at hand, since this reader checks the documents' shape alone; the files are
 * left as the editor saved them, so a map of an older format is served lifted like any stored map.
 * Null for an archive that holds no such map, which the game's conversion reads instead.
 */
async function editorMapImport(
  bytes: Uint8Array,
  options: LocalConversionOptions,
): Promise<PreparedLocalImport | null> {
  const zip = await readMapZip(bytes);
  if (!zip.ok) return null;
  const encoder = new TextEncoder();
  const files = new Map<MapFileSuffix, Uint8Array>();
  for (const [suffix, text] of zip.texts) files.set(suffix, encoder.encode(text));
  const assets = new Map<string, MapAssetFile>();
  for (const [id, asset] of zip.assets) {
    assets.set(id, asset);
    const suffix = assetSuffix({ id, type: asset.type });
    if (!isMapFileSuffix(suffix)) throw new Error(`Invalid map asset ${suffix}`);
    files.set(suffix, asset.bytes);
  }
  const parsed = readMapDocuments({ copy: 'whole', ...storedMapOf(zip.texts), assets: zip.assets });
  if ('stage' in parsed)
    throw new MapImportError('decode-failed', `map zip: its documents are refused at ${parsed.stage}`);
  if (parsed.meta.header.map !== zip.mapId)
    throw new MapImportError('decode-failed', 'map zip: its documents name another map');
  if (mapAssetsProblem(parsed.meta.assets, assets) !== null)
    throw new MapImportError('decode-failed', 'map zip: its assets do not match their listing');
  // A map may hold no text yet, as a fresh one does; the meta document carries its title.
  const languages = textLanguages(parsed.main.texts);
  const fingerprint = mapRulesFingerprint(
    parsed.main,
    [...parsed.subMaps].map(([id, scope]) => ({ id, ...scope })),
  );
  const record: InstallableMap['record'] = {
    version: INSTALLED_MAP_RECORD_VERSION,
    source: 'editor',
    revision: crypto.randomUUID(),
    mapId: zip.mapId,
    entryId: zip.mapId,
    fingerprint,
    irVersion: options.irVersion ?? IR_VERSION,
    mapFormat: parsed.meta.header.format,
    languages,
    // A row the list reads before its cache is made again; the store's relist replaces it.
    index: {
      id: zip.mapId,
      fingerprint,
      minimap: false,
      provenance: { kind: 'user', folder: zip.mapId },
    },
    installedAt: options.installedAt,
    size: [...files.values()].reduce((sum, file) => sum + file.byteLength, 0),
    suffixes: [...files.keys()],
    editor: {
      width: parsed.main.terrain.width,
      height: parsed.main.terrain.height,
      copyOf: parsed.meta.origin.copyOf?.map ?? null,
      binnedAt: null,
      // No build and no format make the store's relist check the documents against the content.
      check: {
        pack: null,
        release: parsed.meta.identity.saved?.release ?? '',
        build: null,
        format: null,
        refused: [],
      },
    },
  };
  return { source: null, maps: [{ record, files }], scriptReports: [], warnings: [], skipped: [] };
}

/** Reads, unpacks, converts and serializes in a Worker; no generated document crosses as a JS tree. */
export async function prepareLocalImport(
  raw: LocalMapInput,
  options: LocalConversionOptions,
): Promise<PreparedLocalImport> {
  const input = checkedLocalInput(raw);
  const progress = options.onProgress ?? (() => undefined);
  let fingerprint: string;
  let tree: MapTree;
  if (input.kind === 'archive') {
    progress({ phase: 'reading', done: 0, total: 1 });
    const bytes = new Uint8Array(await input.file.arrayBuffer());
    fingerprint = await digest(bytes);
    const editorMap = await editorMapImport(bytes, options);
    if (editorMap !== null) return editorMap;
    progress({ phase: 'unpacking', done: 0, total: 1 });
    tree = await openArchive(bytes, {
      name: input.name,
      ...(options.unrarWasm === undefined ? {} : { unrarWasm: options.unrarWasm }),
    });
  } else {
    let done = 0;
    const hashes: [string, string][] = [];
    const files = new Map(input.files.map((item) => [item.path, item.file]));
    progress({ phase: 'reading', done, total: files.size });
    tree = await treeFromFolder(files.keys(), async (path) => {
      const file = files.get(path);
      if (file === undefined) throw new Error('Missing picked file');
      const bytes = new Uint8Array(await file.arrayBuffer());
      hashes.push([path, await digest(bytes)]);
      progress({ phase: 'reading', done: ++done, total: files.size });
      return bytes;
    });
    fingerprint = jsonFingerprint(hashes);
  }
  if (options.previous !== undefined && options.previous.fingerprint !== fingerprint)
    throw new MapImportError('decode-failed', 'Retained source fingerprint differs');
  const previous =
    options.previous ?? options.knownSources?.find((source) => source.fingerprint === fingerprint);
  const sourceName = previous?.name ?? input.name;
  const warnings: string[] = [];
  const converted = await convertMapTree(tree, {
    provenance: 'user',
    tables: conversionTables(options.view),
    opus: options.opus,
    rootName: input.kind === 'archive' ? sourceName.replace(/\.[^.]+$/, '') || 'map' : sourceName,
    onProgress: (conversion) => progress({ phase: 'converting', conversion }),
    onWarning: (message) => warnings.push(message),
  });
  // Repacking an archive or changing only its text replaces the same playable map pack.
  const entryId =
    previous?.entryId ?? `user-${jsonFingerprint(converted.maps.map((map) => map.index.fingerprint).sort())}`;
  const ranked = converted.maps
    .map((map, index) => ({ fingerprint: map.index.fingerprint, index }))
    .sort((a, b) =>
      a.fingerprint < b.fingerprint ? -1 : a.fingerprint > b.fingerprint ? 1 : a.index - b.index,
    );
  const ranks = new Map(ranked.map((item, rank) => [item.index, rank + 1]));
  const names = converted.maps.map((map, i) => ({
    folder: map.folder,
    mapId: previous?.maps[i]?.mapId ?? `${entryId}-${ranks.get(i)}`,
  }));
  if (
    previous !== undefined &&
    (names.length !== previous.maps.length ||
      names.some((item, i) => previous?.maps[i]?.folder !== item.folder))
  )
    throw new MapImportError('decode-failed', 'Retained map pack no longer converts completely');
  const maps: InstallableMap[] = converted.maps.map((map, i) => {
    const mapId = names[i]?.mapId;
    if (mapId === undefined) throw new Error('Missing local map identity');
    const renamed = renamedMap(map, mapId);
    const { index } = renamed;
    const files = new Map<MapFileSuffix, Uint8Array>();
    for (const [name, file] of mapFiles(renamed)) {
      const suffix = name.slice(mapId.length);
      if (!isMapFileSuffix(suffix)) throw new Error(`Invalid map file ${name}`);
      files.set(suffix, typeof file === 'string' ? new TextEncoder().encode(file) : file);
    }
    return {
      record: {
        version: INSTALLED_MAP_RECORD_VERSION,
        source: 'original',
        revision: crypto.randomUUID(),
        mapId,
        entryId,
        fingerprint: index.fingerprint,
        irVersion: options.irVersion ?? IR_VERSION,
        mapFormat: MAP_FORMAT_VERSION,
        languages: textLanguages(renamed.documents.texts),
        index,
        installedAt: options.installedAt,
        size: [...files.values()].reduce((sum, bytes) => sum + bytes.byteLength, 0),
        suffixes: [...files.keys()],
      },
      files,
    };
  });
  return {
    maps,
    scriptReports: converted.maps.map((map) => map.scriptReport),
    source: {
      record: {
        kind: 'local-source',
        version: LOCAL_SOURCE_VERSION,
        entryId,
        name: sourceName,
        fingerprint,
        size: localInputBytes(input),
        maps: names,
      },
      input: { ...input, name: sourceName },
    },
    warnings,
    skipped: converted.skipped.map((item) => item.folder),
  };
}
