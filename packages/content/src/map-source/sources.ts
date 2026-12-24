import type { MapsIndexEntry } from '@open-northland/data';
import { IR_VERSION } from '@open-northland/data/ir-version';
import { type FormatStep, MAP_FORMAT_VERSION } from '@open-northland/map-format';
import { CLIENT_BUILD, DATA_PACK } from '@open-northland/platform/build-version';
import { diag } from '@open-northland/platform/log';
import { loadMapList } from '../map/maps-index.js';
import { type ContentFetch, contentFetch } from '../url.js';
import type { MapFileSource } from './files.js';
import {
  type CheckedStage,
  convertedFor,
  holdsEditorDocument,
  type InstalledMapRecord,
  inBin,
} from './installed.js';
import { scannedMapsFolder } from './maps-folder.js';
import { type InstalledMapStore, installedMapStore } from './store.js';

/** What a running build checks a map with: its own stages, and the data pack and content version
 *  whose names they read. */
export interface RunningContent {
  readonly build: string | null;
  readonly pack: string | null;
  readonly irVersion: number;
  /** The steps it lifts an older map format by, the format's own when absent. */
  readonly formatSteps?: readonly FormatStep[];
}

/** This build's own. */
export const RUNNING_CONTENT: RunningContent = {
  build: CLIENT_BUILD,
  pack: DATA_PACK,
  irVersion: IR_VERSION,
};

/** Why the game does not play a listed map, as its record tells without reading the map's files: an
 *  editor map's saved documents a stage refuses, or documents of a newer map format and the release
 *  that saved them, empty when the record does not say. */
export type ListedRefusal =
  | { readonly kind: 'draft'; readonly stage: CheckedStage }
  | { readonly kind: 'newer'; readonly release: string };

/**
 * What a list tells of an editor map before its files are read: made in a newer map format, or the
 * first stage its last save found refusing it. A verdict counts only under the build that found it,
 * a content-names stage only for the content it ran with; otherwise the map lists as playable and its
 * start decides.
 */
export function listedRefusal(record: InstalledMapRecord, running: RunningContent): ListedRefusal | null {
  const check = record.editor?.check;
  if (record.source !== 'editor' || check === undefined) return null;
  if (record.mapFormat > MAP_FORMAT_VERSION) return { kind: 'newer', release: check.release };
  if (check.build !== running.build) return null;
  const sameContent =
    check.pack !== null && check.pack === running.pack && record.irVersion === running.irVersion;
  const first = check.refused.find((stage) => sameContent || stage.stage !== 'contentNames');
  return first === undefined ? null : { kind: 'draft', stage: first };
}

/** What an installed map remembers of the conversion it came from. */
export interface InstalledMapRef {
  readonly entryId: string;
  readonly fingerprint: string;
  readonly irVersion: number;
  /** The store revision the source's fetch serves, and refuses any other. */
  readonly revision: string;
}

/** One map the game knows of, and where its files load from. */
export interface MapSource {
  /** The listing row, retaining the map's original provenance. */
  readonly entry: MapsIndexEntry;
  /** Present on an installed catalogue map. */
  readonly catalog?: InstalledMapRef;
  /** Present on an imported map; user maps travel through the relay, never an API reference. */
  readonly local?: InstalledMapRef;
  /** Set on a map the editor saved: its stored documents are the map itself, which the editor opens
   *  and saves over. */
  readonly editor?: true;
  /** Set on an installed map whose store holds the editor's document; the shipped content holds none. */
  readonly editorDocument?: true;
  /** Converted for another content version or map format: must be rebuilt or downloaded before playing. */
  readonly stale: boolean;
  /** Set on a listed map the game will not play, with the reason. */
  readonly refused?: ListedRefusal;
  /** Serves the map's `/maps/<id><suffix>` paths. */
  readonly fetch: ContentFetch;
  /** Where an installed map's menu picture shows from: its own store. */
  readonly pictureUrl?: string;
  /** Where an installed map's custom-people icon pictures show from, by asset id. */
  readonly peopleIconUrls?: ReadonlyMap<string, string>;
}

/** An installed record with what its store resolved for it. */
export interface InstalledSource {
  readonly record: InstalledMapRecord;
  readonly fetch: ContentFetch;
  readonly pictureUrl: string | null;
  readonly peopleIconUrls?: ReadonlyMap<string, string>;
}

/**
 * The shipped index joined with installed maps. A shipped map wins over an installed one
 * with the same id, which the API's own id prefix keeps from happening.
 */
export function mergeMapSources(
  shipped: readonly MapsIndexEntry[],
  installed: readonly InstalledSource[],
  running: RunningContent,
  shippedFetch: ContentFetch,
): readonly MapSource[] {
  const ids = new Set(shipped.map((entry) => entry.id.toLowerCase()));
  const sources: MapSource[] = shipped.map((entry) => ({ entry, stale: false, fetch: shippedFetch }));
  for (const { record, fetch: files, pictureUrl, peopleIconUrls } of installed) {
    if (ids.has(record.mapId.toLowerCase())) continue;
    ids.add(record.mapId.toLowerCase());
    const refused = listedRefusal(record, running);
    sources.push({
      entry: record.index,
      [record.index.provenance?.kind === 'user' ? 'local' : 'catalog']: {
        entryId: record.entryId,
        fingerprint: record.fingerprint,
        irVersion: record.irVersion,
        revision: record.revision,
      },
      ...(record.source === 'editor' ? { editor: true } : {}),
      ...(holdsEditorDocument(record) ? { editorDocument: true } : {}),
      // A newer map lists with its release: no build of this one plays it.
      stale: refused?.kind !== 'newer' && !convertedFor(record, running.irVersion, running.formatSteps),
      ...(refused === null ? {} : { refused }),
      fetch: files,
      ...(pictureUrl === null ? {} : { pictureUrl }),
      ...(peopleIconUrls === undefined || peopleIconUrls.size === 0 ? {} : { peopleIconUrls }),
    });
  }
  return sources;
}

/** Where `source`'s files load from; none for a map awaiting a rebuild or download. A map neither
 *  installed nor imported is served with the page. */
export function mapFileSource(source: MapSource | null): MapFileSource | null {
  if (source === null || source.stale) return null;
  const served = source.catalog === undefined && source.local === undefined;
  return { mapId: source.entry.id, fetch: source.fetch, served };
}

export interface MapSourceDeps {
  readonly shipped: () => Promise<readonly MapsIndexEntry[]>;
  readonly store: () => InstalledMapStore | null;
  readonly running: RunningContent;
}

/** Where a map's files load from and the rules fingerprint of those files, from one read of the
 *  registry: an installed map's fetch serves the revision that fingerprint was verified for, and
 *  refuses its files once a later save or install replaced them. */
export interface ServedMap {
  readonly fetch: ContentFetch;
  /** Whether that fetch serves the editor's document of the map, which only an installed map's store
   *  may hold. */
  readonly editorDocument: boolean;
  /** As installing or saving the map verified it, or as the shipped list names it; null for a map
   *  the game does not serve. */
  readonly rules: string | null;
}

export interface MapSourceRegistry {
  /** Every known map, including those still awaiting a rebuild or download. Read fresh on each call: an install from
   *  the catalogue screen shows in the next list. */
  sources(): Promise<readonly MapSource[]>;
  find(mapId: string): Promise<MapSource | null>;
  /** The fetch that serves `mapId`'s files: its installed store's, else `fallback` (the page origin). */
  fetchFor(mapId: string, fallback?: ContentFetch): Promise<ContentFetch>;
  /** That fetch with the rules fingerprint of the files it serves. */
  served(mapId: string, fallback?: ContentFetch): Promise<ServedMap>;
}

export function createMapSourceRegistry(deps: MapSourceDeps): MapSourceRegistry {
  const installed = async (): Promise<readonly InstalledSource[]> => {
    const store = deps.store();
    if (store === null) return [];
    try {
      // A map in the editor's bin is removed for the game.
      const records = (await store.list()).filter((record) => !inBin(record));
      return await Promise.all(
        records.map(async (record) => {
          const iconIds = [
            ...new Set(
              (record.index.peoples ?? []).flatMap((people) =>
                people.icon?.kind === 'picture' ? [people.icon.asset] : [],
              ),
            ),
          ];
          const iconEntries = await Promise.all(
            iconIds.map(async (id) => [id, await store.pictureUrl(record, id)] as const),
          );
          return {
            record,
            fetch: store.fetchFor(record),
            pictureUrl: await store.pictureUrl(record),
            ...(iconEntries.length === 0
              ? {}
              : {
                  peopleIconUrls: new Map(
                    iconEntries.filter((entry): entry is readonly [string, string] => entry[1] !== null),
                  ),
                }),
          };
        }),
      );
    } catch (error) {
      diag.warn('content', 'installed maps unavailable', { error: String(error) });
      return [];
    }
  };
  const sources = async (shippedFetch: ContentFetch = contentFetch) => {
    const [listed, local] = await Promise.all([deps.shipped(), installed()]);
    return mergeMapSources(listed, local, deps.running, shippedFetch);
  };
  const served = async (mapId: string, fallback: ContentFetch = contentFetch): Promise<ServedMap> => {
    const key = mapId.toLowerCase();
    const source = (await sources(fallback)).find((item) => item.entry.id.toLowerCase() === key);
    if (source === undefined) return { fetch: fallback, editorDocument: false, rules: null };
    const installed = source.catalog ?? source.local;
    // A shipped map's fetch is `fallback` itself.
    if (installed === undefined)
      return { fetch: source.fetch, editorDocument: false, rules: source.entry.fingerprint };
    if (source.stale) return { fetch: fallback, editorDocument: false, rules: null };
    // An editor map's stored fingerprint may be another build's: the map's start waits for this one's.
    const fresh = source.editor === true ? await deps.store()?.fresh(source.entry.id) : null;
    const editorDocument = source.editorDocument === true;
    return { fetch: source.fetch, editorDocument, rules: fresh?.fingerprint ?? installed.fingerprint };
  };
  return {
    sources: () => sources(),
    async find(mapId) {
      const key = mapId.toLowerCase();
      return (await sources()).find((source) => source.entry.id.toLowerCase() === key) ?? null;
    },
    fetchFor: async (mapId, fallback) => (await served(mapId, fallback)).fetch,
    served,
  };
}

const registry = createMapSourceRegistry({
  shipped: () => loadMapList(),
  store: installedMapStore,
  running: RUNNING_CONTENT,
});

export const loadMapSources = (): Promise<readonly MapSource[]> => registry.sources();
export const findMapSource = (mapId: string): Promise<MapSource | null> => registry.find(mapId);
/** The fetch the map loaders read `mapId` through. */
export const mapFetch = (mapId: string, fallback?: ContentFetch): Promise<ContentFetch> =>
  registry.fetchFor(mapId, fallback);
/** The fetch the map loaders read `mapId` through and the rules fingerprint of what it serves, the
 *  whole map's, which a save of the map or of any of its sub-maps records. */
export const servedMap = (mapId: string, fallback?: ContentFetch): Promise<ServedMap> =>
  registry.served(mapId, fallback);

/** The maps a list shows: every source this build reads as stored, those it will not play included.
 *  The desktop's maps folder is read again first, so what a person put there or changed shows. */
export async function listedMapSources(): Promise<readonly MapSource[]> {
  await scannedMapsFolder();
  return (await loadMapSources()).filter((source) => !source.stale);
}

/** The maps a menu may start: every listed source the game plays. */
export async function playableMapSources(): Promise<readonly MapSource[]> {
  return (await listedMapSources()).filter((source) => source.refused === undefined);
}
