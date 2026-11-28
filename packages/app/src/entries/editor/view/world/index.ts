import { type DiagEntry, diag, relayWorkerLog } from '../../../../diag/log.js';
import { endpointPort } from '../../../../session/worker/port.js';
import { errorFromWire, type WireError, type WorkerFault } from '../../../../session/worker/protocol.js';
import type { EditorWorld } from './build.js';
import type { EditorWorldContent, EditorWorldRequest } from './rebuild.js';
import { transferablesOf } from './terrain-post.js';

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

export interface EditorWorldHostDeps extends EditorWorldContent {
  /** The documents as they stand when the worker is free to build them. */
  readonly read: () => EditorWorldRequest;
  /** A world, with the request it was built from. */
  readonly onWorld: (world: EditorWorld, request: EditorWorldRequest) => void;
  /** The documents built no world, or the worker failed: the view keeps the world it draws. */
  readonly onFailure: (error: Error) => void;
}

/** The editor's world, built in a worker of its own each time the map's documents ask for it. */
export interface EditorWorldHost {
  /** Ask for the world of the documents as they stand. While a world builds, later asks wait and are
   *  answered together by one build of the newest documents. */
  request(): void;
  /** Resolves once no world builds or waits to. */
  idle(): Promise<void>;
  /** Whether the newest world asked for left out its script, which the content could not lower, or
   *  was refused: a change of what a world does not read may then still change the world drawn. */
  behind(): boolean;
  /** End the worker; nothing is told after. */
  dispose(): void;
}

export function createEditorWorldHost(deps: EditorWorldHostDeps): EditorWorldHost {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const port = endpointPort(worker, () => worker.terminate());
  /** The request the worker builds now. */
  let building: EditorWorldRequest | null = null;
  /** Whether a world was asked for since the worker took its request. */
  let waiting = false;
  let behind = false;
  let idle: (() => void)[] = [];
  let disposed = false;

  const post = (message: ToEditorWorld, transfer?: readonly ArrayBuffer[]): void =>
    port.post(message, transfer);
  const next = (): void => {
    if (!waiting) {
      for (const resolve of idle) resolve();
      idle = [];
      return;
    }
    waiting = false;
    building = deps.read();
    behind = building.script === null;
    const { terrain } = building;
    post({ kind: 'build', request: building }, terrain === null ? [] : transferablesOf(terrain));
  };
  const fail = (error: Error): void => {
    building = null;
    behind = true;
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
    request() {
      waiting = true;
      if (building === null) next();
    },
    idle: () =>
      building === null && !waiting ? Promise.resolve() : new Promise<void>((resolve) => idle.push(resolve)),
    behind: () => behind,
    dispose() {
      disposed = true;
      port.close();
    },
  };
}
