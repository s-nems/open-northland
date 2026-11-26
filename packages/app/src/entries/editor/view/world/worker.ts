import { type DiagEntry, diag } from '../../../../diag/log.js';
import { captureWorkerFaults, type FaultScope } from '../../../../session/worker/fault-capture.js';
import { endpointPort, type MessageEndpoint } from '../../../../session/worker/port.js';
import { wireError } from '../../../../session/worker/protocol.js';
import type { EditorWorld } from './build.js';
import type { FromEditorWorld, ToEditorWorld } from './index.js';
import { createEditorWorldBuilder } from './rebuild.js';

// A dedicated worker's global scope posts and listens as its `Worker` does from the other side; the
// DOM typings the app compiles against describe a window instead.
const scope = globalThis as unknown as MessageEndpoint & FaultScope & { close(): void };
const port = endpointPort(scope, () => scope.close());
const post = (message: FromEditorWorld): void => port.post(message);
// A throw outside a build reaches the view as a fault with the worker's stack.
captureWorkerFaults(scope, post);
let build: ReturnType<typeof createEditorWorldBuilder> | null = null;
port.listen((data) => {
  const message = data as ToEditorWorld;
  if (message.kind === 'open') {
    build = createEditorWorldBuilder(message);
    return;
  }
  if (build === null) throw new Error('the editor world was asked for before its content');
  const startMs = performance.now();
  const logged = diag.written;
  const log = (): readonly DiagEntry[] => diag.tail(diag.written - logged);
  let world: EditorWorld;
  try {
    world = build(message.request);
  } catch (error) {
    // The worker stays for the next documents, which may build.
    post({ kind: 'refused', error: wireError(error), log: log() });
    return;
  }
  post({ kind: 'built', world, buildMs: performance.now() - startMs, log: log() });
});
