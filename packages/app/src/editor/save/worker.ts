import { workerMapStore } from './platform-store.js';
import { encodeMapPreview } from './preview.js';
import { type SavePort, serveSaves } from './serve.js';

const now = (): number => Date.now();

serveSaves(globalThis as unknown as SavePort, {
  open: (desktop) => workerMapStore(desktop, now),
  now,
  encodePreview: encodeMapPreview,
});
