import type { AssetId, LoweringRows, MapAssetFile } from '@open-northland/data/map-format';
import type { CopyStamp, SaveStamp } from '@open-northland/editor/io';
import type { MapModel } from '@open-northland/editor/model';
import { changesOf, postedMap } from './changes.js';
import type { SaveFailure, SaveRequest, SaveResponse } from './protocol.js';

/** The page's end of the save worker. */
export interface SaveLink {
  post(request: SaveRequest, transfer?: Transferable[]): void;
  /** `receive` takes each answer; `failed` is told once when the worker died. */
  listen(receive: (response: SaveResponse) => void, failed: (error: Error) => void): void;
  close(): void;
}

export interface MapSaverDeps {
  readonly model: MapModel;
  /** Whether the library holds the map: false for a copy the editor made at open and not yet saved. */
  readonly stored: boolean;
  readonly content: LoweringRows;
  /** Starts a save worker. */
  readonly connect: () => SaveLink;
  /** The shell's map store for the worker on desktop; null in a browser. */
  readonly desktopPort: () => MessagePort | null;
  /** The release and the instant a save is stamped with. */
  readonly stamp: () => SaveStamp;
}

/** What the top bar's save state shows. */
export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'failed';

/** How a save ended: written or already there, or refused with the reason. */
export type SaveOutcome =
  | { readonly saved: true; readonly mapId: string }
  | { readonly saved: false; readonly failure: SaveFailure };

/**
 * The saves of the open map. It counts the model's changes since the last save the store took, and
 * on a save hands the worker what changed since; a refused save leaves that count as it was, so the
 * map stays unsaved and the next save carries the same changes again.
 */
export interface MapSaver {
  /** The id the map is stored under. */
  readonly mapId: string;
  readonly status: SaveStatus;
  /** Whether the library holds the map. */
  readonly stored: boolean;
  /** Whether the model holds changes no save has stored. */
  readonly unsaved: boolean;
  /** Why the last save was refused; null once a save succeeds. */
  readonly failure: SaveFailure | null;
  /** The instant of the newest save the library holds, UTC; null for a map it holds nothing of. */
  readonly savedAt: string | null;
  /** Saves the map; a save already under way is the one answered. */
  save(): Promise<SaveOutcome>;
  /** Saves the map as it is open under a new identity and leaves the stored one alone. */
  saveCopy(copy: CopyStamp): Promise<SaveOutcome>;
  /** Calls `listener` whenever the status, `stored` or `failure` changed. */
  listen(listener: () => void): () => void;
  dispose(): void;
}

export function createMapSaver(deps: MapSaverDeps): MapSaver {
  const { model } = deps;
  const listeners = new Set<() => void>();
  /** The model's change count the library holds, and the meta revision stored with it. */
  let savedGeneration = model.generation;
  let storedRevision: number | null = deps.stored ? model.meta.identity.revision : null;
  let savedAt = deps.stored ? (model.meta.identity.saved?.at ?? null) : null;
  /** The assets the library is known to hold; unknown until the first answer, so empty. */
  let storedAssets: ReadonlySet<AssetId> = new Set();
  let failure: SaveFailure | null = null;
  let saving: Promise<SaveOutcome> | null = null;
  let link: SaveLink | null = null;
  let nextId = 0;
  const pending = new Map<number, (response: SaveResponse) => void>();

  const unsaved = (): boolean => model.generation > savedGeneration;
  const tell = (): void => {
    for (const listener of listeners) listener();
  };
  let wasUnsaved = unsaved();
  const stopModel = model.listen(() => {
    if (wasUnsaved) return;
    wasUnsaved = true;
    tell();
  });

  const connected = (): SaveLink => {
    if (link !== null) return link;
    const opened = deps.connect();
    link = opened;
    opened.listen(
      (response) => {
        const settle = pending.get(response.id);
        pending.delete(response.id);
        settle?.(response);
      },
      (error) => {
        // The next save starts another worker with the map as it then stands.
        if (link === opened) link = null;
        opened.close();
        for (const [id, settle] of pending) {
          settle({ kind: 'refused', id, failure: { kind: 'failed', message: error.message } });
        }
        pending.clear();
      },
    );
    const desktop = deps.desktopPort();
    opened.post(
      { kind: 'open', map: postedMap(model), stored: storedRevision, content: deps.content, desktop },
      desktop === null ? [] : [desktop],
    );
    return opened;
  };
  const ask = (order: Omit<Extract<SaveRequest, { kind: 'save' }>, 'kind' | 'id'>): Promise<SaveResponse> => {
    const id = nextId++;
    return new Promise((resolve) => {
      pending.set(id, resolve);
      try {
        connected().post({ kind: 'save', id, ...order });
      } catch (error) {
        pending.delete(id);
        const message = error instanceof Error ? error.message : String(error);
        resolve({ kind: 'refused', id, failure: { kind: 'failed', message } });
      }
    });
  };
  /** The files of the listed assets the library is not known to hold; every listed one for a copy. */
  const assetsToSend = (all: boolean): Map<AssetId, MapAssetFile> => {
    const files = new Map<AssetId, MapAssetFile>();
    for (const { id } of model.meta.assets) {
      const file = all || !storedAssets.has(id) ? model.assetFiles.get(id) : undefined;
      if (file !== undefined) files.set(id, file);
    }
    return files;
  };
  const run = async (copy: CopyStamp | undefined): Promise<SaveOutcome> => {
    // A worker started now takes the map as it stands, before the changes are read.
    connected();
    const at = model.generation;
    const stamp = deps.stamp();
    const response = await ask({
      changes: changesOf(model, model.edited(savedGeneration)),
      assets: assetsToSend(copy !== undefined),
      stamp,
      ...(copy === undefined ? {} : { copy }),
    });
    if (response.kind === 'refused') {
      failure = response.failure;
      return { saved: false, failure };
    }
    if (copy === undefined) {
      savedGeneration = at;
      wasUnsaved = unsaved();
      storedRevision = response.revision;
      storedAssets = new Set(response.assets);
      if (response.wrote || savedAt === null) savedAt = stamp.at;
      failure = null;
    }
    return { saved: true, mapId: response.mapId };
  };
  const start = (copy?: CopyStamp): Promise<SaveOutcome> => {
    if (saving !== null) return saving;
    const started = run(copy).finally(() => {
      saving = null;
      tell();
    });
    saving = started;
    tell();
    return started;
  };

  // Started with the editor, not with the first save: a build the host has since dropped could no
  // longer fetch the worker, and the map would have no way into the library.
  connected();

  return {
    mapId: model.meta.identity.id,
    get status() {
      if (saving !== null) return 'saving';
      if (failure !== null) return 'failed';
      return unsaved() ? 'unsaved' : 'saved';
    },
    get stored() {
      return storedRevision !== null;
    },
    get unsaved() {
      return unsaved();
    },
    get failure() {
      return failure;
    },
    get savedAt() {
      return savedAt;
    },
    save: () => start(),
    saveCopy: (copy) => start(copy),
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      stopModel();
      listeners.clear();
      link?.close();
      link = null;
    },
  };
}

/** A save worker of this page. */
export function workerSaveLink(): SaveLink {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  return {
    post: (request, transfer = []) => worker.postMessage(request, transfer),
    listen(receive, failed) {
      worker.onmessage = (event: MessageEvent<SaveResponse>) => receive(event.data);
      worker.onerror = (event) => failed(new Error(event.message || 'The save worker failed'));
      worker.onmessageerror = () => failed(new Error('A save answer could not be read'));
    },
    close: () => worker.terminate(),
  };
}
