import { type DiagEntry, diag, relayWorkerLog } from '../../../../diag/log.js';
import { endpointPort } from '../../../../session/worker/port.js';
import { errorFromWire, type WireError, type WorkerFault } from '../../../../session/worker/protocol.js';
import type { EditorWorld } from './build.js';
import type { EditorWorldContent, EditorWorldRequest } from './rebuild.js';

/** What the view posts its world's worker: the content once, then each world's documents. */
export type ToEditorWorld =
  | ({ readonly kind: 'open' } & EditorWorldContent)
  | { readonly kind: 'build'; readonly request: EditorWorldRequest };

/** What the world's worker posts: a world with how long it took, the failure of a build the documents
 *  refused, or a fault of the worker itself; each build with the log it wrote. */
export type FromEditorWorld =
  | {
      readonly kind: 'built';
      readonly world: EditorWorld;
      readonly buildMs: number;
      readonly log: readonly DiagEntry[];
    }
  | { readonly kind: 'refused'; readonly error: WireError; readonly log: readonly DiagEntry[] }
  | { readonly kind: 'fault'; readonly fault: WorkerFault };

/** Which documents a world is asked for after: the script alone, or the terrain too. */
export type WorldChange = 'script' | 'terrain';

export interface EditorWorldHostDeps extends EditorWorldContent {
  /** The documents as they stand when the worker is free to build them, the terrain only when it
   *  changed since the build before. */
  readonly read: (withTerrain: boolean) => EditorWorldRequest;
  /** A world, with the request it was built from. */
  readonly onWorld: (world: EditorWorld, request: EditorWorldRequest) => void;
  /** The documents built no world, or the worker failed: the view keeps the world it draws. */
  readonly onFailure: (error: Error) => void;
}

/** The editor's world, built in a worker of its own each time the map's documents ask for it. */
export interface EditorWorldHost {
  /** Ask for the world of the documents as they stand. While a world builds, later asks wait and are
   *  answered together by one build of the newest documents. */
  request(change: WorldChange): void;
  /** Resolves once no world builds or waits to. */
  idle(): Promise<void>;
  /** End the worker; nothing is told after. */
  dispose(): void;
}

export function createEditorWorldHost(deps: EditorWorldHostDeps): EditorWorldHost {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const port = endpointPort(worker, () => worker.terminate());
  /** The request the worker builds now. */
  let building: EditorWorldRequest | null = null;
  /** What was asked for since the worker took its request. */
  let waiting: WorldChange | null = null;
  /** Whether the worker last built the terrain as it stood then; false until a build with it succeeds. */
  let terrainBuilt = false;
  let idle: (() => void)[] = [];
  let disposed = false;

  const post = (message: ToEditorWorld): void => port.post(message);
  const next = (): void => {
    if (waiting === null) {
      for (const resolve of idle) resolve();
      idle = [];
      return;
    }
    const withTerrain = waiting === 'terrain' || !terrainBuilt;
    waiting = null;
    building = deps.read(withTerrain);
    if (withTerrain) terrainBuilt = false;
    post({ kind: 'build', request: building });
  };
  const fail = (error: Error): void => {
    building = null;
    deps.onFailure(error);
    next();
  };
  port.listenFailure((error) => {
    if (!disposed) fail(error);
  });
  port.listen((data, receiveMs) => {
    if (disposed) return;
    const message = data as FromEditorWorld;
    if (message.kind === 'fault') {
      fail(errorFromWire(message.fault.error));
      return;
    }
    relayWorkerLog(message.log);
    if (message.kind === 'refused') {
      fail(errorFromWire(message.error));
      return;
    }
    const request = building;
    if (request === null) return;
    building = null;
    terrainBuilt = true;
    diag.info('boot', 'editor world built', {
      buildMs: Math.round(message.buildMs),
      receiveMs: Math.round(receiveMs),
      entities: message.world.snapshot.entities.length,
      terrain: request.terrain !== null,
    });
    deps.onWorld(message.world, request);
    next();
  });
  post({ kind: 'open', ir: deps.ir, content: deps.content });

  return {
    request(change) {
      if (waiting !== 'terrain') waiting = change;
      if (building === null) next();
    },
    idle: () =>
      building === null && waiting === null
        ? Promise.resolve()
        : new Promise<void>((resolve) => idle.push(resolve)),
    dispose() {
      disposed = true;
      port.close();
    },
  };
}
