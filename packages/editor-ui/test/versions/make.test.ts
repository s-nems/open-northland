import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { storedTexts } from '@open-northland/editor/io';
import { MAP_FORMAT_VERSION, type MapFileSuffix } from '@open-northland/map-format';
import { readMapZip } from '@open-northland/map-import/map-zip';
import { desktopMapStoreOver } from '@open-northland/platform/desktop-bridge';
import { diag } from '@open-northland/platform/log';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createShellMapStores } from '../../../desktop/src/maps/combined.js';
import { serveMapPort } from '../../../desktop/src/maps/port.js';
import { MAP_ID, storedFiles } from '../../../editor/test/fixtures/map.js';
import { STORED_STAMP } from '../../../editor/test/support/save-stamps.js';
import { browserMapVersionStore } from '../../src/versions/browser.js';
import { desktopMapVersionStore } from '../../src/versions/desktop.js';
import { makeVersion } from '../../src/versions/make.js';
import { KEPT_AUTO_VERSIONS, type MapVersionStore } from '../../src/versions/store.js';

const PICTURE_ID = '0123456789abcdef';
const PICTURE = `.asset-${PICTURE_ID}.png` as const;
/** The terrain preview the editor bakes again at a save: a file the meta document does not list. */
const PREVIEW = '.asset-fedcba9876543210.png' as const;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const LABEL = '4.0';
const DESCRIPTION = 'Nowe drogi.\nMniej wilków.';
/** The fixture map's title in its own language, which a named version's file name starts with. */
const TITLE = 'Dolina';
const REVISION = 4;
const MADE_AT = Date.UTC(2026, 11, 3, 14, 5);
const MINUTE_MS = 60_000;

/** The fixture map's files as its store serves them, named `4.0` with a description and a picture,
 *  and the preview. */
function servedFiles(): ReadonlyMap<MapFileSuffix, Uint8Array> {
  const texts = storedTexts(storedFiles());
  const meta = JSON.parse(texts.get('.meta.json') ?? '{}') as Record<string, Record<string, unknown>>;
  texts.set(
    '.meta.json',
    JSON.stringify({
      ...meta,
      identity: { ...meta.identity, version: { label: LABEL, description: DESCRIPTION, revision: REVISION } },
      assets: [{ id: PICTURE_ID, type: 'image/png', bytes: PNG.byteLength }],
    }),
  );
  const encoder = new TextEncoder();
  return new Map<MapFileSuffix, Uint8Array>([
    ...[...texts].map(([suffix, text]) => [suffix, encoder.encode(text)] as const),
    [PICTURE, PNG],
    [PREVIEW, PNG],
  ]);
}

/** Makes a version on `versions` and reads it back, then makes enough automatic ones to prune. */
async function roundTrip(versions: MapVersionStore): Promise<void> {
  const files = servedFiles();
  const made = await makeVersion(versions, MAP_ID, files, { kind: 'manual' }, MADE_AT);
  if (made.kind !== 'made') throw new Error(`no version: ${made.kind}`);
  const [listed, ...others] = await versions.list(MAP_ID);
  expect(others).toEqual([]);
  expect(listed).toEqual({
    kind: 'manual',
    name: `${TITLE} ${LABEL}.zip`,
    label: LABEL,
    description: DESCRIPTION,
    revision: REVISION,
    savedAt: Date.parse(STORED_STAMP.at),
    release: '0.9.0',
    mapFormat: MAP_FORMAT_VERSION,
    madeAt: MADE_AT,
    size: expect.any(Number),
  });
  const bytes = await versions.read(MAP_ID, made.version.name);
  if (bytes === null) throw new Error('the version reads nothing back');
  expect(listed?.size).toBe(bytes.byteLength);
  const zip = await readMapZip(bytes);
  if (!zip.ok) throw new Error(zip.refusal);
  // The export's files: every document and the listed picture, never the preview.
  expect([...zip.texts.keys(), ...[...zip.assets.keys()].map((id) => `.asset-${id}.png`)].sort()).toEqual(
    [...files.keys()].filter((suffix) => suffix !== PREVIEW).sort(),
  );
  expect(Buffer.from(zip.assets.get(PICTURE_ID)?.bytes ?? []).equals(Buffer.from(PNG))).toBe(true);

  for (let at = 1; at <= KEPT_AUTO_VERSIONS + 1; at++)
    await makeVersion(versions, MAP_ID, files, { kind: 'auto', reason: 'session' }, MADE_AT + at * MINUTE_MS);
  const kept = await versions.list(MAP_ID);
  expect(kept.filter((each) => each.kind === 'auto').map((each) => each.madeAt)).toEqual(
    [6, 5, 4, 3, 2].map((at) => MADE_AT + at * MINUTE_MS),
  );
  expect(kept.some((each) => each.kind === 'manual')).toBe(true);
}

describe('making a version of a map', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('stores the export zip in the browser, lists it with what it says of itself and prunes the automatic ones', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
    await roundTrip(browserMapVersionStore());
  });

  it('keeps the version it just made though the clock was set back since the others', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
    const versions = browserMapVersionStore();
    const auto = { kind: 'auto', reason: 'beforeRestore' } as const;
    for (let at = 0; at < KEPT_AUTO_VERSIONS; at++)
      await makeVersion(versions, MAP_ID, servedFiles(), auto, MADE_AT + at * MINUTE_MS);
    const made = await makeVersion(versions, MAP_ID, servedFiles(), auto, MADE_AT - MINUTE_MS);
    if (made.kind !== 'made') throw new Error(`no version: ${made.kind}`);
    expect(await versions.read(MAP_ID, made.version.name)).not.toBeNull();
  });

  it('warns of an automatic version a prune could not remove', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
    const warn = vi.spyOn(diag, 'warn').mockImplementation(() => undefined);
    const versions: MapVersionStore = { ...browserMapVersionStore(), remove: async () => 'failed' };
    for (let at = 0; at <= KEPT_AUTO_VERSIONS; at++)
      await makeVersion(
        versions,
        MAP_ID,
        servedFiles(),
        { kind: 'auto', reason: 'session' },
        MADE_AT + at * MINUTE_MS,
      );
    expect(warn).toHaveBeenCalledWith('content', 'an automatic version was not pruned', {
      mapId: MAP_ID,
      name: expect.any(String),
    });
    warn.mockRestore();
  });

  describe('on desktop', () => {
    let root: string;
    beforeEach(async () => {
      root = await mkdtemp(join(tmpdir(), 'on-make-version-'));
    });
    afterEach(() => rm(root, { recursive: true, force: true }));

    it("does the same through the shell's port, as a worker reaches it", async () => {
      const { port1, port2 } = new MessageChannel();
      const stores = createShellMapStores(root, (path) => rm(path, { recursive: true }));
      // A version lies in its map's folder, which the map's first save makes.
      const files = [...servedFiles()];
      const record = { mapId: MAP_ID, source: 'editor', revision: crypto.randomUUID() };
      await stores.maps.commit(
        [],
        [{ record: { ...record, suffixes: files.map(([suffix]) => suffix) }, files }],
      );
      serveMapPort(
        {
          on: (_event, listener) =>
            port2.addEventListener('message', (event) => listener({ data: event.data })),
          postMessage: (message) => port2.postMessage(message),
          start: () => port2.start(),
        },
        stores,
      );
      try {
        await roundTrip(desktopMapVersionStore(desktopMapStoreOver(port1)));
      } finally {
        port1.close();
        port2.close();
      }
    });
  });
});
