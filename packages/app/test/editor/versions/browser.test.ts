import type { MapFileSuffix } from '@open-northland/map-format';
import { mapZip } from '@open-northland/map-import/map-zip';
import { IDBFactory, IDBKeyRange, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browserInstalledMapStorage, inDb, VERSIONS } from '../../../src/content/map-source/storage.js';
import { browserMapVersionStore } from '../../../src/editor/versions/browser.js';

const LAKE = 'lake';
const HILL = 'hill';
const MADE_AT = Date.UTC(2026, 11, 3, 14, 5);

/** A zip of map `mapId` at `revision`, labelled `label`, described `description`. */
function zipOf(mapId: string, revision: number, label?: string, description?: string): Uint8Array {
  const version = { label, ...(description === undefined ? {} : { description }), revision };
  const meta = {
    header: { document: 'meta', format: 1, map: mapId },
    identity: { revision, ...(label === undefined ? {} : { version }) },
  };
  return mapZip(
    mapId,
    new Map<MapFileSuffix, Uint8Array>([['.meta.json', new TextEncoder().encode(JSON.stringify(meta))]]),
  );
}

const same = (a: Uint8Array | null, b: Uint8Array): boolean =>
  a !== null && Buffer.from(a).equals(Buffer.from(b));

describe('versions in the browser', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps each version under a name of its own per map, reads it back and removes it alone', async () => {
    const versions = browserMapVersionStore();
    const first = zipOf(LAKE, 3, '4.0');
    const again = zipOf(LAKE, 4, '4.0');
    const hill = zipOf(HILL, 1, '4.0');
    await versions.put(LAKE, { kind: 'manual' }, first, MADE_AT);
    await versions.put(LAKE, { kind: 'manual' }, again, MADE_AT + 1);
    await versions.put(HILL, { kind: 'manual' }, hill, MADE_AT);
    expect((await versions.list(LAKE)).map((each) => [each.name, each.revision])).toEqual([
      ['4.0 (2).zip', 4],
      ['4.0.zip', 3],
    ]);
    expect(same(await versions.read(LAKE, '4.0.zip'), first)).toBe(true);
    expect(await versions.read(LAKE, 'missing.zip')).toBeNull();

    expect(await versions.remove(LAKE, '4.0.zip')).toBe('removed');
    expect((await versions.list(LAKE)).map((each) => each.name)).toEqual(['4.0 (2).zip']);
    expect((await versions.list(HILL)).map((each) => each.name)).toEqual(['4.0.zip']);
  });

  it("lists a version's description, and a record of the layout before as one without", async () => {
    const versions = browserMapVersionStore();
    await versions.put(
      LAKE,
      { kind: 'manual' },
      zipOf(LAKE, 3, '4.0', 'Nowe drogi.\nMniej wilków.'),
      MADE_AT,
    );
    const entry = {
      kind: 'manual',
      name: '3.0.zip',
      label: '3.0',
      revision: 2,
      savedAt: null,
      release: '0.9.0',
      mapFormat: 1,
      madeAt: MADE_AT - 1,
      size: 1,
    };
    await inDb(VERSIONS, 'readwrite', (txn) => {
      txn.objectStore(VERSIONS).put({ version: 1, entry }, [LAKE, entry.name]);
      txn.objectStore(VERSIONS).put({ version: 3, entry: { ...entry, name: 'x.zip' } }, [LAKE, 'x.zip']);
    });
    expect((await versions.list(LAKE)).map((each) => [each.name, each.description])).toEqual([
      ['4.0.zip', 'Nowe drogi.\nMniej wilków.'],
      ['3.0.zip', null],
    ]);
  });

  it('answers a full quota and a zip of another map as failures, storing nothing', async () => {
    const versions = browserMapVersionStore();
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      if (this.name === 'version-files') throw new DOMException('', 'QuotaExceededError');
      return put.call(this, value, key);
    });
    expect(await versions.put(LAKE, { kind: 'auto', reason: 'session' }, zipOf(LAKE, 1), MADE_AT)).toEqual({
      kind: 'full',
    });
    vi.restoreAllMocks();
    const other = await versions.put(LAKE, { kind: 'manual' }, zipOf(HILL, 1), MADE_AT);
    expect(other.kind).toBe('failed');
    expect(await versions.list(LAKE)).toEqual([]);
  });

  it('opens a database of the schema before versions with its maps kept', async () => {
    const opening = indexedDB.open('open-northland-installed-maps', 1);
    opening.onupgradeneeded = () => {
      opening.result.createObjectStore('records');
      opening.result.createObjectStore('files').put(new Uint8Array([7]), `${LAKE}.json`);
    };
    await new Promise((resolve) => {
      opening.onsuccess = resolve;
    });
    opening.result.close();

    expect(await browserInstalledMapStorage().readFile(LAKE, '.json')).toEqual(new Uint8Array([7]));
    const versions = browserMapVersionStore();
    expect((await versions.put(LAKE, { kind: 'manual' }, zipOf(LAKE, 1, '1.0'), MADE_AT)).kind).toBe('made');
  });
});
