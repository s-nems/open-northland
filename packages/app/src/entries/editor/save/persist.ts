import { desktopMaps } from '../../../view/platform/desktop-bridge.js';

/** The part of the browser's storage manager the library asks. */
export interface KeptStorage {
  persist(): Promise<boolean>;
  persisted(): Promise<boolean>;
}

/** The browser's storage manager on the web build, where the browser may evict the library under
 *  storage pressure; null on desktop, whose library lives on disk, and in a browser without one. */
function webStorage(): KeptStorage | null {
  if (desktopMaps() !== null || typeof navigator === 'undefined') return null;
  const { storage } = navigator;
  return storage !== undefined && typeof storage.persist === 'function' ? storage : null;
}

let asked: Promise<boolean> | null = null;

/** Asks the browser, once a page, to keep the library when it runs short of room: once the editor
 *  holds a map the library stores. Answers whether it keeps it. */
export function keepLibrary(storage: KeptStorage | null = webStorage()): Promise<boolean> {
  if (storage === null) return Promise.resolve(false);
  asked ??= storage
    .persisted()
    .then((kept) => kept || storage.persist())
    .catch(() => false);
  return asked;
}

/** Whether the browser keeps the library: false when it may evict it, null where nobody asks. */
export async function libraryKept(storage: KeptStorage | null = webStorage()): Promise<boolean | null> {
  if (storage === null) return null;
  return storage.persisted().catch(() => false);
}
