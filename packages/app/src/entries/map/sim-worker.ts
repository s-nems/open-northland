import { captureWorkerFaults, type FaultScope } from '@open-northland/world/session/worker/fault-capture';
import { buildMapWorkerWorld } from '@open-northland/world/session/worker/map-world-boot';
import { endpointPort, type MessageEndpoint } from '@open-northland/world/session/worker/port';
import { serveSession } from '@open-northland/world/session/worker/serve';

// A dedicated worker's global scope posts and listens as its `Worker` does from the other side; the
// DOM typings the app compiles against describe a window instead.
const scope = globalThis as unknown as MessageEndpoint & FaultScope & { close(): void };
const port = endpointPort(scope, () => scope.close());
captureWorkerFaults(scope, (message) => port.post(message));
serveSession(port, buildMapWorkerWorld);
