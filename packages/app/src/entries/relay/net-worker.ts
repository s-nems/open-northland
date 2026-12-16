import { captureWorkerFaults, type FaultScope } from '@open-northland/world/session/worker/fault-capture';
import { serveRelay } from '@open-northland/world/session/worker/net-serve';
import { endpointPort, type MessageEndpoint } from '@open-northland/world/session/worker/port';
import { buildRelayedMapWorld } from '../map/world-inputs.js';

// A dedicated worker's global scope posts and listens as its `Worker` does from the other side; the
// DOM typings the app compiles against describe a window instead.
const scope = globalThis as unknown as MessageEndpoint & FaultScope & { close(): void };
const port = endpointPort(scope, () => scope.close());
captureWorkerFaults(scope, (message) => port.post(message));
serveRelay(port, buildRelayedMapWorld);
