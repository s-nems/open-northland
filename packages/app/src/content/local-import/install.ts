import type { MapConversionView } from '@open-northland/map-format';
import type { InstalledMapStore } from '../map-source/store.js';
import { convertLocalMap, type LocalImportOptions } from './client.js';
import type { LocalMapInput } from './input.js';

export interface LocalInstallOptions extends LocalImportOptions {
  readonly store: InstalledMapStore;
  /** The content rows the maps are lifted with (`loadMapConversionView`). */
  readonly view: MapConversionView;
  readonly convert?: typeof convertLocalMap;
  readonly now?: () => number;
  readonly onSaving?: () => void;
}

/** Storage may finish after cancellation; its result must not start a conversion. */
async function readForImport<T>(read: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  if (signal === undefined) return read();
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    void Promise.resolve()
      .then(() => {
        signal.throwIfAborted();
        return read();
      })
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
}

/** Nothing is written until conversion finishes. The web store replaces input and output atomically. */
export async function installLocalMap(input: LocalMapInput, options: LocalInstallOptions) {
  const knownSources = await readForImport(() => options.store.sources(), options.signal);
  options.signal?.throwIfAborted();
  const prepared = await (options.convert ?? convertLocalMap)(
    { input, installedAt: (options.now ?? Date.now)(), knownSources, view: options.view },
    options,
  );
  options.signal?.throwIfAborted();
  options.onSaving?.();
  if (prepared.source === null) {
    const [map] = prepared.maps;
    if (map === undefined) throw new Error('A map import stored no map');
    await options.store.install(map.record.entryId, prepared.maps);
    // The store makes the map's listing row and check again against the running content.
    const record = await options.store.fresh(map.record.mapId);
    return record === null ? prepared : { ...prepared, maps: [{ ...map, record }] };
  }
  await options.store.install(prepared.source.record.entryId, prepared.maps, prepared.source);
  return prepared;
}

/** Rebuilds from retained input, never from an older generated schema, preserving map ids. */
export async function reconvertLocalMap(entryId: string, options: LocalInstallOptions) {
  const source = await readForImport(() => options.store.readSource(entryId), options.signal);
  options.signal?.throwIfAborted();
  if (source === null) throw new Error('Local map source is unavailable');
  const prepared = await (options.convert ?? convertLocalMap)(
    {
      input: source.input,
      previous: source.record,
      installedAt: (options.now ?? Date.now)(),
      view: options.view,
    },
    options,
  );
  options.signal?.throwIfAborted();
  options.onSaving?.();
  if (prepared.source === null) throw new Error('A retained map was read as an editor map');
  await options.store.install(entryId, prepared.maps, prepared.source, source.record);
  return prepared;
}
