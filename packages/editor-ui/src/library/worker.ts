import { workerMapStore } from '../save/platform-store.js';
import { type LibraryPort, serveLibrary } from './serve.js';

const now = (): number => Date.now();

serveLibrary(globalThis as unknown as LibraryPort, { open: (desktop) => workerMapStore(desktop, now), now });
