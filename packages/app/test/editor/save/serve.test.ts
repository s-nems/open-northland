import { SubMapId } from '@open-northland/data';
import type { MapModel } from '@open-northland/editor/model';
import { blankScope } from '@open-northland/editor/terrain';
import * as mapFormat from '@open-northland/map-format';
import { mapVersion } from '@open-northland/map-format';
import { mapZipVersion } from '@open-northland/map-import/map-versions';
import { readMapZip } from '@open-northland/map-import/map-zip';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GROUND, RULES } from '../../../../editor/test/support/sub-map-rules.js';
import type { SaveStore } from '../../../src/editor/save/serve.js';
import type { MapVersionStore } from '../../../src/editor/versions/store.js';
import { COPY_ID, copiedModel, directLink, saverOf, storedMap, watchedStorage } from './support.js';

const STROKE = { name: { key: 'heightStroke', params: {} }, stage: 'terrain' } as const;
const NODE = 4;

/** A cap on the map's documents in place of the game's, under the test library's budget: the fixture
 *  fits under it, the fixture with a sub-map of 120 x 120 cells does not. */
const CAP = 128 * 1024;
const TOWER = SubMapId.parse('s2');

function raise(model: MapModel, height: number): void {
  const edit = model.editTerrain(null);
  edit.set('elevation', NODE, height);
  edit.finish(STROKE);
}

/** A map the library holds after a first session, and a store whose versions `versions` may stand in
 *  for. */
async function storedCopy(versions?: (kept: MapVersionStore) => MapVersionStore) {
  const watched = watchedStorage();
  const open = (): SaveStore => {
    const save = watched.open();
    return versions === undefined ? save : { ...save, versions: versions(save.versions) };
  };
  const model = copiedModel();
  expect(await saverOf(model, false, () => directLink(open)).save()).toMatchObject({ saved: true });
  const { versions: kept } = open();
  return { ...watched, open, model, kept };
}

/** The elevation the zip of version `name` holds at `NODE` of the main terrain, and its meta. */
async function versionOf(versions: MapVersionStore, name: string) {
  const zip = await versions.read(COPY_ID, name);
  if (zip === null) throw new Error(`no version ${name}`);
  const read = await readMapZip(zip);
  if (!read.ok) throw new Error(read.refusal);
  return { facts: await mapZipVersion(zip), terrain: read.texts.get('.terrain.json') ?? '' };
}

describe("the editor's versions of the open map", () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the map as a session found it, once, before its first save that writes', async () => {
    const { open, model, kept, storage } = await storedCopy();
    expect(await kept.list(COPY_ID)).toEqual([]);
    const before = (await storedMap(storage, COPY_ID)).files.get('.terrain.json');

    // A new session over the stored map: a save that writes nothing keeps nothing.
    const saver = saverOf(model, true, () => directLink(open));
    expect(await saver.save()).toMatchObject({ saved: true });
    expect(await kept.list(COPY_ID)).toEqual([]);

    raise(model, 70);
    expect(await saver.save()).toMatchObject({ saved: true });
    raise(model, 90);
    expect(await saver.save()).toMatchObject({ saved: true });

    const [session, ...others] = await kept.list(COPY_ID);
    expect(others).toEqual([]);
    expect(session).toMatchObject({ kind: 'auto', reason: 'session', revision: 1 });
    const zipped = await versionOf(kept, session?.name ?? '');
    expect(zipped.terrain).toBe(new TextDecoder().decode(before));
  });

  it('keeps no session version of a map a restore just wrote', async () => {
    const { open, model, kept } = await storedCopy();
    const saver = saverOf(model, true, () => directLink(open), { restored: true });
    raise(model, 70);
    expect(await saver.save()).toMatchObject({ saved: true });
    expect(await kept.list(COPY_ID)).toEqual([]);
  });

  it('warns of a session version it could not keep and saves all the same', async () => {
    const { open, model, storage } = await storedCopy((kept) => ({
      ...kept,
      put: async () => ({ kind: 'full' }),
    }));
    const saver = saverOf(model, true, () => directLink(open));
    raise(model, 70);
    expect(await saver.save()).toMatchObject({ saved: true, sessionVersionLost: true });
    expect((await storedMap(storage, COPY_ID)).meta.identity.revision).toBe(2);
    raise(model, 90);
    const next = await saver.save();
    expect(next.saved && next.sessionVersionLost).toBeFalsy();
  });

  it('names a version at the revision of its save and keeps the stored map as it', async () => {
    const { open, model, kept, storage } = await storedCopy();
    const saver = saverOf(model, true, () => directLink(open));
    const description = 'Nowe drogi.\nMniej wilków.';
    const outcome = await saver.nameVersion({ label: '4.0', description });
    expect(outcome).toMatchObject({ saved: true, named: { kind: 'made', version: { kind: 'manual' } } });
    const { meta } = await storedMap(storage, COPY_ID);
    expect(meta.identity).toMatchObject({ revision: 2, version: { label: '4.0', description, revision: 2 } });
    expect(mapVersion(meta)).toEqual({ label: '4.0', changed: false });

    const named = outcome.saved ? outcome.named : undefined;
    if (named?.kind !== 'made') throw new Error('no version was named');
    expect(named.version).toMatchObject({ name: 'Dolina 4.0.zip', label: '4.0', description, revision: 2 });
    expect((await versionOf(kept, named.version.name)).facts).toMatchObject({
      label: '4.0',
      description,
      revision: 2,
    });
    // Naming wrote over the stored map, so the session's own version came first.
    expect((await kept.list(COPY_ID)).map((version) => version.kind)).toEqual(['manual', 'auto']);

    // An edit after naming reads as the label with changes.
    raise(model, 70);
    expect(await saver.save()).toMatchObject({ saved: true });
    expect(mapVersion((await storedMap(storage, COPY_ID)).meta)).toEqual({ label: '4.0', changed: true });
  });

  it('answers a label named again with no change since with the version it already keeps', async () => {
    const { open, model, kept } = await storedCopy();
    const saver = saverOf(model, true, () => directLink(open));
    const first = await saver.nameVersion({ label: '4.0' });
    const again = await saver.nameVersion({ label: '4.0' });
    expect(again).toMatchObject({
      saved: true,
      named: { kind: 'made', version: { name: 'Dolina 4.0.zip' } },
    });
    expect(first.saved && again.saved && again.named).toEqual(first.saved ? first.named : undefined);
    expect((await kept.list(COPY_ID)).filter((version) => version.kind === 'manual')).toHaveLength(1);
  });
});

describe('a save past the size the game loads', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is refused with the size, leaves the stored map as it was, and goes through once the map fits', async () => {
    vi.spyOn(mapFormat, 'MAX_MAP_DOCUMENT_BYTES', 'get').mockReturnValue(CAP);
    const { open, model, storage } = await storedCopy();
    const saver = saverOf(model, true, () => directLink(open));
    const listed = {
      ...model.meta,
      subMaps: [...model.meta.subMaps, { id: TOWER, title: { pol: 'Wieża' } }],
    };
    const scope = blankScope({ map: COPY_ID, subMap: TOWER }, { width: 120, height: 120 }, GROUND, RULES);
    const added = model.addSubMap(listed, scope, { name: { key: 'test', params: {} }, stage: 'rules' });

    const refused = await saver.save();
    expect(refused).toMatchObject({ saved: false, failure: { kind: 'tooLarge' } });
    expect(!refused.saved && refused.failure.kind === 'tooLarge' && refused.failure.bytes > CAP).toBe(true);
    expect((await storedMap(storage, COPY_ID)).meta.subMaps.map(({ id }) => id)).not.toContain(TOWER);

    added.revert();
    expect(await saver.save()).toMatchObject({ saved: true });
  });
});
