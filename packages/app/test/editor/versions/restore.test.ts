import { EDITOR_FORMAT, type MapModel } from '@open-northland/editor/model';
import {
  EDITOR_DOCUMENT_SUFFIX,
  MAP_FORMAT_VERSION,
  type MapFileSuffix,
  mapVersion,
} from '@open-northland/map-format';
import { mapZip } from '@open-northland/map-import/map-zip';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_NAMES } from '../../../../editor/test/fixtures/map.js';
import { LOWERING } from '../../../../editor/test/io/support.js';
import { REHEARSAL_STEP, rehearsalTexts } from '../../../../map-format/test/support/rehearsal-format.js';
import type { InstalledMapRecord } from '../../../src/content/map-source/installed.js';
import type { SaveStore } from '../../../src/editor/save/serve.js';
import { type RestoreOrder, RestoreRefused, restoreVersion } from '../../../src/editor/versions/restore.js';
import {
  COPY_ID,
  copiedModel,
  directLink,
  MADE,
  saverOf,
  storedMap,
  storeRevision,
  watchedStorage,
} from '../save/support.js';

const STROKE = { name: { key: 'heightStroke', params: {} }, stage: 'terrain' } as const;
const RESTORED = { release: '0.9.2', at: '2026-12-03T18:00:00Z' };
const NOW = Date.UTC(2026, 11, 3, 18);
const LABEL = '4.0';
const NAMED = `Dolina ${LABEL}.zip`;

function raise(model: MapModel, height: number): void {
  const edit = model.editTerrain(null);
  edit.set('elevation', 4, height);
  edit.finish(STROKE);
}

/** A stored map named `4.0` at revision 2 and edited once since, at revision 3. */
async function namedThenEdited() {
  const watched = watchedStorage();
  const model = copiedModel();
  await saverOf(model, false, () => directLink(watched.open)).save();
  const saver = saverOf(model, true, () => directLink(watched.open));
  await saver.nameVersion({ label: LABEL });
  raise(model, 70);
  await saver.save();
  return { ...watched, model, saver };
}

const order = (name: string): RestoreOrder => ({
  mapId: COPY_ID,
  name,
  stamp: RESTORED,
  storeRevision: storeRevision(),
});

const into = (save: SaveStore) => ({ save, content: LOWERING, names: CONTENT_NAMES });

async function refusalOf(run: Promise<void>) {
  try {
    await run;
  } catch (error) {
    if (error instanceof RestoreRefused) return error.failure;
    throw error;
  }
  throw new Error('the restore went through');
}

describe('restoring a version of a map', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('puts the version back at the next revision, its label following the content', async () => {
    const { storage, open } = await namedThenEdited();
    const save = open();
    const named = await storedMap(storage, COPY_ID);
    expect(mapVersion(named.meta)).toEqual({ label: LABEL, changed: true });

    await restoreVersion(into(save), order(NAMED), NOW);
    const restored = await storedMap(storage, COPY_ID);
    expect(restored.meta.identity).toEqual({
      revision: 4,
      created: MADE,
      saved: RESTORED,
      version: { label: LABEL, revision: 4 },
    });
    expect(restored.map.main.terrain).not.toEqual(named.map.main.terrain);

    // The map as it stood is kept first; put back, it reads "4.0 + changes" again.
    const before = (await save.versions.list(COPY_ID)).find(
      (each) => each.kind === 'auto' && each.reason === 'beforeRestore',
    );
    expect(before).toMatchObject({ revision: 3, label: LABEL });
    await restoreVersion(into(save), order(before?.name ?? ''), NOW);
    const again = await storedMap(storage, COPY_ID);
    expect(again.meta.identity).toMatchObject({ revision: 5, version: { label: LABEL, revision: 4 } });
    expect(mapVersion(again.meta)).toEqual({ label: LABEL, changed: true });
    expect(again.map.main.terrain).toEqual(named.map.main.terrain);
  });

  it('refuses and changes nothing when the stored map cannot be kept first', async () => {
    const { storage, open } = await namedThenEdited();
    const save = open();
    const refusing: SaveStore = {
      ...save,
      versions: { ...save.versions, put: async () => ({ kind: 'full' }) },
    };
    const files = (await storedMap(storage, COPY_ID)).files;
    expect(await refusalOf(restoreVersion(into(refusing), order(NAMED), NOW))).toEqual({
      kind: 'notKept',
      put: { kind: 'full' },
    });
    expect((await storedMap(storage, COPY_ID)).files).toEqual(files);
  });

  it('refuses and writes nothing when a save lands while the stored map is kept first', async () => {
    const { storage, open, model, saver } = await namedThenEdited();
    const save = open();
    const racing: SaveStore = {
      ...save,
      versions: {
        ...save.versions,
        put: async (...args) => {
          const made = await save.versions.put(...args);
          raise(model, 90);
          await saver.save();
          return made;
        },
      },
    };
    expect(await refusalOf(restoreVersion(into(racing), order(NAMED), NOW))).toEqual({ kind: 'changed' });
    const stored = await storedMap(storage, COPY_ID);
    expect(stored.meta.identity.revision).toBe(4);
    expect(stored.meta.identity.saved).not.toEqual(RESTORED);
  });

  const binned = ({ editor, ...record }: InstalledMapRecord): readonly InstalledMapRecord[] =>
    editor === undefined ? [] : [{ ...record, editor: { ...editor, binnedAt: NOW } }];
  const gone = (): readonly InstalledMapRecord[] => [];
  it.each([
    ['in the bin', binned],
    ['gone', gone],
  ] as const)('refuses a map %s as removed and keeps no version', async (_, listed) => {
    const { open } = await namedThenEdited();
    const save = open();
    const held = await save.versions.list(COPY_ID);
    const elsewhere: SaveStore = {
      ...save,
      store: {
        ...save.store,
        list: async () => (await save.store.list()).flatMap((record) => listed(record)),
      },
    };
    expect(await refusalOf(restoreVersion(into(elsewhere), order(NAMED), NOW))).toEqual({ kind: 'removed' });
    expect(await save.versions.list(COPY_ID)).toEqual(held);
  });

  it('keeps an editor document this build leaves out as the version holds it', async () => {
    const { storage, open } = await namedThenEdited();
    const save = open();
    const { files } = await storage.readMap(COPY_ID);
    const newer = new TextEncoder().encode(JSON.stringify({ editorFormat: EDITOR_FORMAT + 1 }));
    const zip = mapZip(COPY_ID, new Map([...files, [EDITOR_DOCUMENT_SUFFIX, newer]]));
    const kept = await save.versions.put(COPY_ID, { kind: 'manual' }, zip, NOW);
    if (kept.kind !== 'made') throw new Error('the version was not kept');
    await restoreVersion(into(save), order(kept.version.name), NOW);
    expect((await storage.readMap(COPY_ID)).files.get(EDITOR_DOCUMENT_SUFFIX)).toEqual(newer);
  });

  it('lifts a version of an older format and refuses one of a newer format', async () => {
    const { storage, open } = await namedThenEdited();
    const save = open();
    const { files } = await storedMap(storage, COPY_ID);
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    const texts = new Map(
      [...files].flatMap(([suffix, bytes]) =>
        suffix.endsWith('.json') ? [[suffix, decoder.decode(bytes)] as const] : [],
      ),
    );
    const assets = [...files].filter(([suffix]) => !suffix.endsWith('.json'));
    const zipOf = (documents: ReadonlyMap<MapFileSuffix, string>) =>
      mapZip(
        COPY_ID,
        new Map([
          ...[...documents].map(([suffix, text]) => [suffix, encoder.encode(text)] as const),
          ...assets,
        ]),
      );
    const kind = { kind: 'auto', reason: 'beforeImport' } as const;

    const older = await save.versions.put(COPY_ID, kind, zipOf(rehearsalTexts(texts)), NOW);
    if (older.kind !== 'made') throw new Error('the older version was not kept');
    await restoreVersion(into(save), order(older.version.name), NOW, [REHEARSAL_STEP]);
    const lifted = await storedMap(storage, COPY_ID);
    expect(lifted.meta.header.format).toBe(MAP_FORMAT_VERSION);
    expect(lifted.meta.title).toEqual({ pol: 'Dolina' });

    const newer = new Map(texts);
    const meta = JSON.parse(newer.get('.meta.json') ?? '{}') as { header: object };
    newer.set(
      '.meta.json',
      JSON.stringify({ ...meta, header: { ...meta.header, format: MAP_FORMAT_VERSION + 1 } }),
    );
    const later = await save.versions.put(COPY_ID, kind, zipOf(newer), NOW + 1);
    if (later.kind !== 'made') throw new Error('the newer version was not kept');
    expect(await refusalOf(restoreVersion(into(save), order(later.version.name), NOW))).toEqual({
      kind: 'newer',
      format: MAP_FORMAT_VERSION + 1,
    });
  });
});
