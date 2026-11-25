import { type DiagEntry, diag, relayWorkerLog } from '../../../../diag/log.js';
import { endpointPort } from '../../../../session/worker/port.js';
import { errorFromWire, type WorkerFault } from '../../../../session/worker/protocol.js';
import type { EditorWorld, EditorWorldInputs } from './build.js';

/** What the world's worker posts: the world with how long it took and the log it wrote meanwhile, or
 *  its failure. */
export type FromEditorWorld =
  | {
      readonly kind: 'built';
      readonly world: EditorWorld;
      readonly buildMs: number;
      readonly log: readonly DiagEntry[];
    }
  | { readonly kind: 'fault'; readonly fault: WorkerFault };

export interface EditorWorldBuild {
  /** Rejects with the worker's error when the build threw there. */
  readonly world: Promise<EditorWorld>;
  /** End the worker before it posts; the world then never settles. */
  dispose(): void;
}

/** Build the editor's world in a worker of its own, which ends once it has posted the world. */
export function buildEditorWorldOffThread(inputs: EditorWorldInputs): EditorWorldBuild {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const port = endpointPort(worker, () => worker.terminate());
  const world = new Promise<EditorWorld>((resolve, reject) => {
    port.listenFailure((error) => {
      port.close();
      reject(error);
    });
    port.listen((data, receiveMs) => {
      port.close();
      const message = data as FromEditorWorld;
      if (message.kind === 'fault') {
        reject(errorFromWire(message.fault.error));
        return;
      }
      relayWorkerLog(message.log);
      diag.info('boot', 'editor world built', {
        buildMs: Math.round(message.buildMs),
        receiveMs: Math.round(receiveMs),
        entities: message.world.snapshot.entities.length,
      });
      resolve(message.world);
    });
  });
  // A boot that halts before it awaits the world must not report the world's failure as unhandled.
  world.catch(() => undefined);
  port.post(inputs);
  return { world, dispose: () => port.close() };
}
