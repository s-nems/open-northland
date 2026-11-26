import { encodeTerrain, type MapAssetFile } from '@open-northland/data/map-format';
import { decodedTerrainOf, type MapModel } from '@open-northland/editor/model';
import type { MapTransferDocuments } from '../../../../../content/transfer/index.js';
import { diag } from '../../../../../diag/log.js';

/** Measures the gzip a room sends a joining player for an envelope's documents and files. */
export interface RoomMeasure {
  /** The envelope's compressed bytes; null when it could not be measured. */
  measure(
    mapId: string,
    documents: MapTransferDocuments,
    files: ReadonlyMap<string, MapAssetFile>,
  ): Promise<number | null>;
  dispose(): void;
}

/** One measure the worker runs, and its answer. */
export interface RoomMeasureRequest {
  readonly id: number;
  readonly mapId: string;
  readonly documents: MapTransferDocuments;
  readonly files: ReadonlyMap<string, MapAssetFile>;
}
export interface RoomMeasureResponse {
  readonly id: number;
  readonly bytes: number | null;
}

/**
 * Measures in a worker, which writes and compresses the envelope off the page's thread: with a map's
 * files at their cap that is about a second of work. The worker starts on the first measure; one that
 * fails answers its open measures with null and the next measure starts another.
 */
export function workerRoomMeasure(): RoomMeasure {
  let worker: Worker | null = null;
  let next = 0;
  const pending = new Map<number, (bytes: number | null) => void>();
  const stop = (): void => {
    worker?.terminate();
    worker = null;
    for (const settle of pending.values()) settle(null);
    pending.clear();
  };
  const started = (): Worker => {
    if (worker !== null) return worker;
    const spawned = new Worker(new URL('./room-size-worker.ts', import.meta.url), { type: 'module' });
    spawned.onmessage = (event: MessageEvent<RoomMeasureResponse>) => {
      const settle = pending.get(event.data.id);
      pending.delete(event.data.id);
      settle?.(event.data.bytes);
    };
    spawned.onerror = stop;
    spawned.onmessageerror = stop;
    worker = spawned;
    return spawned;
  };
  return {
    measure: (mapId, documents, files) =>
      new Promise((resolve) => {
        const id = next++;
        pending.set(id, resolve);
        try {
          started().postMessage({ id, mapId, documents, files } satisfies RoomMeasureRequest);
        } catch {
          pending.delete(id);
          resolve(null);
        }
      }),
    dispose: stop,
  };
}

/** What a room would send a joining player for the map as it stands: the bytes of its gzip. */
export interface RoomSize {
  /** The last measure, null before the first ends; asks for a new one when the map changed since. */
  current(): number | null;
  dispose(): void;
}

/**
 * The compressed size of the room envelope of `model`'s main map and the files it lists (UI.md
 * „Pliki”, the bar „Pokój”), measured again after a change once asked, off the documents and files
 * the editor holds; `measured` hears each new measure. A listed file whose bytes the editor lacks
 * travels in no envelope and is not counted.
 */
export function createRoomSize(model: MapModel, room: RoomMeasure, measured: () => void): RoomSize {
  let bytes: number | null = null;
  /** The generation the last measure took, and the one a measure under way takes. */
  let measuredAt: number | null = null;
  let measuring = false;
  let disposed = false;

  async function measure(generation: number): Promise<void> {
    measuring = true;
    const { main, meta } = model;
    const files = new Map<string, MapAssetFile>();
    for (const asset of meta.assets) {
      const file = model.assetFiles.get(asset.id);
      if (file !== undefined) files.set(asset.id, file);
    }
    try {
      const documents = {
        map: encodeTerrain(decodedTerrainOf(main.terrain)),
        script: main.script,
        strings: main.strings,
        briefing: main.briefing,
        meta,
      };
      bytes = (await room.measure(meta.identity.id, documents, files)) ?? bytes;
    } catch (error) {
      diag.warn('content', 'room size not measured', { error: String(error) });
    }
    measuredAt = generation;
    measuring = false;
    if (!disposed) measured();
  }

  return {
    current() {
      const generation = model.generation;
      if (!disposed && measuredAt !== generation && !measuring) void measure(generation);
      return bytes;
    },
    dispose() {
      disposed = true;
      room.dispose();
    },
  };
}
