import { type CheckPort, serveChecks } from './serve.js';

serveChecks(globalThis as unknown as CheckPort);
