import { MAP_FORMAT_VERSION, type MapFileSuffix } from '@open-northland/data/map-format';
import { type Browser, type BrowserContext, chromium } from 'playwright';
import type { ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  INSTALLED_MAP_RECORD_VERSION,
  type InstalledMapRecord,
} from '../src/content/map-source/installed.js';
import { startAppDevServer } from './dev-server.js';

/** The web map store's writes against Chromium's own IndexedDB, over the app's dev server. */

/** The modules under test, as the page holds them. */
interface CheckWindow {
  readonly storageCheck: {
    readonly store: typeof import('../src/content/map-source/store.js');
    readonly idb: typeof import('../src/view/runtime/save-load/idb.js');
  };
}

/** A page of the dev server's origin that runs nothing of the app, so the test alone touches storage. */
const BLANK_PAGE = '/installed-map-storage-check.html';
const STORE_MODULE = '/src/content/map-source/store.ts';
const IDB_MODULE = '/src/view/runtime/save-load/idb.ts';
const FINGERPRINT = 'a'.repeat(64);
const PICTURE = '.asset-0123456789abcdef.png';
const RECORDING = '.asset-fedcba9876543210.ogg';
const SUB_MAP = '.sub-s1.json';

let server: ViteDevServer | undefined;
let browser: Browser | undefined;
let origin = '';

beforeAll(async () => {
  ({ server, origin } = await startAppDevServer());
  browser = await chromium.launch({ channel: 'chromium', args: ['--mute-audio'] });
});

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

/** A fresh profile, so each test starts with an empty IndexedDB. */
async function freshContext(): Promise<BrowserContext> {
  if (browser === undefined) throw new Error('the browser did not launch');
  const context = await browser.newContext();
  await context.route(`${origin}${BLANK_PAGE}`, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>storage check</title>' }),
  );
  return context;
}

/** A blank page holding the store and IndexedDB modules the dev server serves. */
async function blankPage(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto(`${origin}${BLANK_PAGE}`);
  await page.addScriptTag({
    type: 'module',
    content: `import * as store from '${STORE_MODULE}'; import * as idb from '${IDB_MODULE}'; window.storageCheck = { store, idb };`,
  });
  await page.waitForFunction(() => 'storageCheck' in window);
  return page;
}

function record(revision: number, suffixes: readonly string[]): InstalledMapRecord {
  return {
    version: INSTALLED_MAP_RECORD_VERSION,
    revision: `00000000-0000-0000-0000-${String(revision).padStart(12, '0')}`,
    mapId: 'a',
    entryId: 'a',
    fingerprint: FINGERPRINT,
    irVersion: 1,
    mapFormat: MAP_FORMAT_VERSION,
    languages: ['pol'],
    index: {
      id: 'a',
      fingerprint: FINGERPRINT,
      minimap: false,
      provenance: { kind: 'catalog', folder: 'a' },
    },
    installedAt: revision,
    size: 0,
    suffixes: suffixes as MapFileSuffix[],
  };
}

/** Map `a` at revision 1, each file holding its own suffix. */
const FIRST = record(1, ['.json', '.script.json', PICTURE, SUB_MAP]);
/** The script rewritten, a recording added and the sub-map gone. */
const SECOND = record(2, ['.json', '.script.json', PICTURE, RECORDING]);
const WRITTEN: readonly (readonly [string, string])[] = [
  ['.script.json', 'new script'],
  [RECORDING, 'recording'],
];
const BEFORE = {
  revision: FIRST.revision,
  files: Object.fromEntries(FIRST.suffixes.map((suffix) => [suffix, suffix])),
};
const AFTER = {
  revision: SECOND.revision,
  files: { '.json': '.json', '.script.json': 'new script', [PICTURE]: PICTURE, [RECORDING]: 'recording' },
};

describe('the web installed-map store', () => {
  it('writes one document and leaves the other files byte-equal', async () => {
    const context = await freshContext();
    const page = await blankPage(context);
    const stored = await page.evaluate(
      async ({ first, second, written }) => {
        const { browserInstalledMapStorage, createInstalledMapStore } = (window as unknown as CheckWindow)
          .storageCheck.store;
        const encode = (text: string) => new TextEncoder().encode(text);
        const storage = browserInstalledMapStorage();
        const store = createInstalledMapStore(storage, { budget: null });
        await store.install('a', [
          { record: first, files: new Map(first.suffixes.map((suffix) => [suffix, encode(suffix)])) },
        ]);
        await store.update(
          second,
          new Map(written.map(([suffix, text]) => [suffix as MapFileSuffix, encode(text)])),
          first.revision,
        );
        const map = await storage.readMap('a');
        return {
          revision: (map.record as InstalledMapRecord).revision,
          files: Object.fromEntries(
            [...map.files].map(([suffix, bytes]) => [suffix, new TextDecoder().decode(bytes)]),
          ),
        };
      },
      { first: FIRST, second: SECOND, written: WRITTEN },
    );
    expect(stored).toEqual(AFTER);
    await context.close();
  });

  it('leaves the map wholly old or wholly new when any IndexedDB request of a write fails', async () => {
    for (let step = 1; ; step++) {
      let calls = 0;
      for (const failure of ['throws', 'aborts'] as const) {
        const context = await freshContext();
        const page = await blankPage(context);
        const outcome = await page.evaluate(
          async ({ first, second, written, step, failure }) => {
            const { browserInstalledMapStorage, createInstalledMapStore } = (window as unknown as CheckWindow)
              .storageCheck.store;
            const encode = (text: string) => new TextEncoder().encode(text);
            const storage = browserInstalledMapStorage();
            const store = createInstalledMapStore(storage, { budget: null });
            await store.install('a', [
              { record: first, files: new Map(first.suffixes.map((suffix) => [suffix, encode(suffix)])) },
            ]);
            // The step-th request either throws as it is made, or is made and its transaction aborts.
            const methods = ['get', 'getAll', 'getAllKeys', 'put', 'delete'] as const;
            const prototype = IDBObjectStore.prototype as unknown as Record<
              string,
              (...args: unknown[]) => unknown
            >;
            const originals = methods.map((name) => [name, prototype[name]] as const);
            let made = 0;
            for (const [name, original] of originals)
              prototype[name] = function (this: IDBObjectStore, ...args: unknown[]) {
                made++;
                if (made === step && failure === 'throws') throw new DOMException('injected', 'UnknownError');
                const request = original?.apply(this, args);
                if (made === step) this.transaction.abort();
                return request;
              };
            const error = await store
              .update(
                second,
                new Map(written.map(([suffix, text]) => [suffix as MapFileSuffix, encode(text)])),
                first.revision,
              )
              .then(
                () => null,
                (reason: unknown) => String(reason),
              );
            for (const [name, original] of originals) if (original !== undefined) prototype[name] = original;
            const map = await storage.readMap('a');
            return {
              error,
              made,
              stored: {
                revision: (map.record as InstalledMapRecord).revision,
                files: Object.fromEntries(
                  [...map.files].map(([suffix, bytes]) => [suffix, new TextDecoder().decode(bytes)]),
                ),
              },
            };
          },
          { first: FIRST, second: SECOND, written: WRITTEN, step, failure },
        );
        calls = outcome.made;
        const label = `request ${step} ${failure}`;
        expect(outcome.stored, label).toEqual(outcome.error === null ? AFTER : BEFORE);
        expect(outcome.error === null, label).toBe(calls < step);
        await context.close();
      }
      if (calls < step) {
        // At least the store's read of its records, the sub-map's deletion and three puts.
        expect(step - 1, 'every request of the write failed once').toBeGreaterThanOrEqual(5);
        return;
      }
    }
  });

  it('answers a browser out of quota with MapStorageFullError and keeps the map', async () => {
    const context = await freshContext();
    const page = await blankPage(context);
    const outcome = await page.evaluate(
      async ({ first, second, written }) => {
        const { browserInstalledMapStorage, createInstalledMapStore } = (window as unknown as CheckWindow)
          .storageCheck.store;
        const encode = (text: string) => new TextEncoder().encode(text);
        const storage = browserInstalledMapStorage();
        const store = createInstalledMapStore(storage, { budget: null });
        await store.install('a', [
          { record: first, files: new Map(first.suffixes.map((suffix) => [suffix, encode(suffix)])) },
        ]);
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = () => {
          throw new DOMException('', 'QuotaExceededError');
        };
        const error = await store
          .update(
            second,
            new Map(written.map(([suffix, text]) => [suffix as MapFileSuffix, encode(text)])),
            first.revision,
          )
          .then(
            () => null,
            (reason: unknown) => (reason instanceof Error ? reason.name : String(reason)),
          );
        IDBObjectStore.prototype.put = put;
        return { error, revision: ((await storage.readMap('a')).record as InstalledMapRecord).revision };
      },
      { first: FIRST, second: SECOND, written: WRITTEN },
    );
    expect(outcome).toEqual({ error: 'MapStorageFullError', revision: FIRST.revision });
    await context.close();
  });

  it('refuses a write against a revision the stored map has left, in the store and in the transaction', async () => {
    const context = await freshContext();
    const page = await blankPage(context);
    const outcome = await page.evaluate(
      async ({ first, second, written, kept }) => {
        const { browserInstalledMapStorage, createInstalledMapStore } = (window as unknown as CheckWindow)
          .storageCheck.store;
        const encode = (text: string) => new TextEncoder().encode(text);
        const storage = browserInstalledMapStorage();
        const store = createInstalledMapStore(storage, { budget: null });
        await store.install('a', [
          { record: first, files: new Map(first.suffixes.map((suffix) => [suffix, encode(suffix)])) },
        ]);
        const files = new Map(written.map(([suffix, text]) => [suffix as MapFileSuffix, encode(text)]));
        const stale = `${first.revision.slice(0, -1)}9`;
        const inStore = await store.update(second, files, stale).then(
          () => null,
          (reason: unknown) => (reason instanceof Error ? reason.name : String(reason)),
        );
        const inTransaction = await storage
          .commit([], [{ record: second, files, keep: { revision: stale, suffixes: kept } }], {
            drop: [],
          })
          .then(
            () => null,
            (reason: unknown) => (reason instanceof Error ? reason.message : String(reason)),
          );
        return {
          inStore,
          inTransaction,
          revision: ((await storage.readMap('a')).record as InstalledMapRecord).revision,
        };
      },
      {
        first: FIRST,
        second: SECOND,
        written: WRITTEN,
        kept: ['.json', PICTURE] as MapFileSuffix[],
      },
    );
    expect(outcome).toEqual({
      inStore: 'InstalledMapChangedError',
      inTransaction: 'Installed map changed before writing',
      revision: FIRST.revision,
    });
    await context.close();
  });
});

it('a transaction fails with the error of the request that failed it', async () => {
  const context = await freshContext();
  const page = await blankPage(context);
  const name = await page.evaluate(async () => {
    const { completed, openDb } = (window as unknown as CheckWindow).storageCheck.idb;
    const db = await openDb('request-error-check', (created) => created.createObjectStore('values'));
    const txn = db.transaction('values', 'readwrite');
    const done = completed(txn);
    txn.objectStore('values').add(1, 'key');
    txn.objectStore('values').add(2, 'key');
    const reason = await done.then(
      () => null,
      (error: unknown) => (error instanceof DOMException ? error.name : String(error)),
    );
    db.close();
    return reason;
  });
  expect(name).toBe('ConstraintError');
  await context.close();
});
