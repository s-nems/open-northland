import { workerMapStore } from './platform-store.js';
import { encodeMapPreview } from './preview.js';
import { type SavePort, serveSaves } from './serve.js';

serveSaves(globalThis as unknown as SavePort, {
  open: workerMapStore,
  now: () => Date.now(),
  encodePreview: encodeMapPreview,
});
