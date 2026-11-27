import { workerMapStore } from '../save/platform-store.js';
import { type LibraryPort, serveLibrary } from './serve.js';

serveLibrary(globalThis as unknown as LibraryPort, { open: workerMapStore, now: () => Date.now() });
