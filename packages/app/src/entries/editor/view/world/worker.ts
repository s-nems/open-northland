import { diag } from '../../../../diag/log.js';
import { captureWorkerFaults, type FaultScope } from '../../../../session/worker/fault-capture.js';
import { endpointPort, type MessageEndpoint } from '../../../../session/worker/port.js';
import { buildEditorWorld, type EditorWorldInputs } from './build.js';
import type { FromEditorWorld } from './index.js';

// A dedicated worker's global scope posts and listens as its `Worker` does from the other side; the
// DOM typings the app compiles against describe a window instead.
const scope = globalThis as unknown as MessageEndpoint & FaultScope & { close(): void };
const port = endpointPort(scope, () => scope.close());
// A build that throws reaches the view as a fault with the worker's stack.
captureWorkerFaults(scope, (message) => port.post(message));
port.listen((data) => {
  const startMs = performance.now();
  const world = buildEditorWorld(data as EditorWorldInputs);
  const built: FromEditorWorld = {
    kind: 'built',
    world,
    buildMs: performance.now() - startMs,
    log: diag.entries(),
  };
  port.post(built);
});
