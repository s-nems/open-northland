import {
  type Asset,
  assetIdOf,
  type MapFileSuffix,
  MetaDocument,
  storedMapOf,
  validateMap,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { type MapSave, type SavedMap, saveMap, storedTexts } from '../../src/io/save.js';
import { type MapModel, openMapModel } from '../../src/model/index.js';
import { CONTENT_NAMES, MAP_ID, openedFixture, SUB_MAP } from '../fixtures/map.js';
import { SAVE_STAMP } from '../support/save-stamps.js';
import { filesOf, LOWERING } from './support.js';

const STROKE = { name: { key: 'heightStroke', params: {} }, stage: 'terrain' } as const;
const REMOVE = { name: { key: 'rules.steps.deleteSubMap', params: {} }, stage: 'rules' } as const;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const DEPS = { stamp: SAVE_STAMP, assetFile: () => undefined, content: LOWERING };
const MAIN = ['.terrain.json', '.script.json', '.meta.json', '.texts.json', '.briefing.json', '.editor.json'];
const SUB = ['.terrain.json', '.script.json', '.texts.json', '.briefing.json'].map(
  (suffix) => `.sub-${SUB_MAP}${suffix}`,
);

function saved(save: MapSave | null): MapSave {
  if (save === null) throw new Error('the save wrote nothing');
  return save;
}

/** The fixture's model and the map as a first save stores it. */
async function storedFixture(): Promise<{ model: MapModel; first: MapSave }> {
  const model = openMapModel(openedFixture().map);
  return { model, first: saved(await saveMap(model, [], null, DEPS)) };
}

function raise(model: MapModel, subMap: typeof SUB_MAP | null, height: number): void {
  const edit = model.editTerrain(subMap);
  edit.set('elevation', 4, height);
  edit.finish(STROKE);
}

function pictureOf(model: MapModel): Asset {
  const id = model.assetFiles.put({ type: 'image/png', bytes: PNG });
  return { id, type: 'image/png', bytes: PNG.byteLength, width: 1, height: 1 };
}

describe('saving a map', () => {
  it('writes every document of the map and its sub-maps the first time, as the format reads them', async () => {
    const { model, first } = await storedFixture();

    expect([...first.documents.keys()].sort()).toEqual([...MAIN, ...SUB].sort());
    expect([...first.suffixes].sort()).toEqual([...MAIN, ...SUB].sort());
    expect(first.saved.stored).toEqual(storedMapOf(first.documents));
    expect(storedTexts(first.saved.stored)).toEqual(first.documents);
    const read = validateMap(filesOf(first.documents), CONTENT_NAMES);
    expect(read.ok).toBe(true);
    // The store now holds what the model holds: saving again writes nothing.
    expect(await saveMap(model, model.edited(0), first.saved, DEPS)).toBeNull();
    const identity = MetaDocument.parse(JSON.parse(first.documents.get('.meta.json') ?? '')).identity;
    expect(identity).toEqual({ ...model.meta.identity, saved: SAVE_STAMP });
    expect(first.index).toMatchObject({ id: MAP_ID, name: { pol: 'Dolina' }, minimap: false });
    expect(first.index.players?.map((seat) => seat.player)).toEqual([0, 1]);
    expect(first.languages).toEqual(['pol']);
  });

  it("writes an edited sub-map document under the sub-map's own suffix and the meta at the next revision", async () => {
    const { model, first } = await storedFixture();
    const since = model.generation;
    raise(model, SUB_MAP, 30);
    const save = saved(await saveMap(model, model.edited(since), first.saved, DEPS));

    expect([...save.documents.keys()]).toEqual([`.sub-${SUB_MAP}.terrain.json`, '.meta.json']);
    expect([...save.suffixes].sort()).toEqual([...first.suffixes].sort());
    const revision = (text: string | undefined) =>
      MetaDocument.parse(JSON.parse(text ?? '')).identity.revision;
    expect(revision(save.documents.get('.meta.json'))).toBe(revision(first.documents.get('.meta.json')) + 1);
    const read = validateMap(filesOf(new Map([...first.documents, ...save.documents])), CONTENT_NAMES);
    expect(read.map?.subMaps.get(SUB_MAP)?.terrain.elevation[4]).toBe(30);
  });

  it("writes the editor's document alone, at the meta document's revision, for a change of it alone", async () => {
    const { model, first } = await storedFixture();
    const since = model.generation;
    model.setEditor({ ...model.editor, ending: { choice: 'eliminate' } }, ['rules']);
    const save = saved(await saveMap(model, model.edited(since), first.saved, DEPS));
    expect([...save.documents.keys()]).toEqual(['.editor.json']);
    expect(JSON.parse(save.documents.get('.editor.json') ?? '')).toMatchObject({
      ending: { choice: 'eliminate' },
    });
    expect(save.saved.stored.documents.meta).toBe(first.saved.stored.documents.meta);
  });

  it('reads the rules fingerprint again for a terrain or script edit, and keeps it for any other', async () => {
    const { model, first } = await storedFixture();
    let since = model.generation;
    model.setDocument(null, 'texts', { ...model.main.texts, texts: { t1: { pol: 'Żegnaj' } } }, ['texts']);
    const texts = saved(await saveMap(model, model.edited(since), first.saved, DEPS));
    expect(texts.saved.fingerprint).toBe(first.saved.fingerprint);
    expect(texts.index.fingerprint).toBe(first.index.fingerprint);

    since = model.generation;
    model.setMeta({ ...model.meta, title: { pol: 'Wąwóz' } }, ['texts']);
    const meta = saved(await saveMap(model, model.edited(since), texts.saved, DEPS));
    expect([...meta.documents.keys()]).toEqual(['.meta.json']);
    expect(meta.saved.fingerprint).toBe(first.saved.fingerprint);

    since = model.generation;
    raise(model, null, 30);
    const terrain = saved(await saveMap(model, model.edited(since), meta.saved, DEPS));
    expect(terrain.saved.fingerprint).not.toBe(first.saved.fingerprint);
    expect(terrain.index.fingerprint).toBe(terrain.saved.fingerprint);

    // A sub-map plays too: its terrain is in the fingerprint, and the row is no joined map's.
    since = model.generation;
    raise(model, SUB_MAP, 30);
    const subMap = saved(await saveMap(model, model.edited(since), terrain.saved, DEPS));
    expect(subMap.saved.fingerprint).not.toBe(terrain.saved.fingerprint);
    expect(subMap.index.joined).toBeUndefined();
  });

  it('drops a sub-map taken off from the store with its suffixes and writes it whole once it is back', async () => {
    const { model, first } = await storedFixture();
    let since = model.generation;
    const step = model.removeSubMap({ ...model.meta, subMaps: [] }, SUB_MAP, REMOVE);
    const removed = saved(await saveMap(model, model.edited(since), first.saved, DEPS));

    expect([...removed.documents.keys()]).toEqual(['.meta.json']);
    expect([...removed.suffixes].sort()).toEqual([...MAIN].sort());
    expect(removed.saved.stored.subMaps.size).toBe(0);
    // The listing numbers the sub-maps in the fingerprint, so it is read again without a script written.
    expect(removed.saved.fingerprint).not.toBe(first.saved.fingerprint);
    expect(validateMap(filesOf(storedTexts(removed.saved.stored)), CONTENT_NAMES).ok).toBe(true);

    since = model.generation;
    step.revert();
    const back = saved(await saveMap(model, model.edited(since), removed.saved, DEPS));
    expect([...back.documents.keys()].sort()).toEqual([...SUB, '.meta.json'].sort());
    expect(back.saved.fingerprint).toBe(first.saved.fingerprint);
  });

  it('writes a listed asset once, keeps it on later saves and drops it when the map lists it no more', async () => {
    const { model, first } = await storedFixture();
    const picture = pictureOf(model);
    const suffix = `.asset-${picture.id}.png` as MapFileSuffix;
    const deps = { ...DEPS, assetFile: model.assetFiles.get };
    let since = model.generation;
    model.setMeta({ ...model.meta, assets: [picture] }, ['texts']);
    const added = saved(await saveMap(model, model.edited(since), first.saved, deps));
    expect([...added.assets]).toEqual([[suffix, PNG]]);
    expect(added.suffixes).toContain(suffix);

    since = model.generation;
    model.setMeta({ ...model.meta, title: { pol: 'Wąwóz' } }, ['texts']);
    const renamed = saved(await saveMap(model, model.edited(since), added.saved, deps));
    expect(renamed.assets.size).toBe(0);
    expect(renamed.suffixes).toContain(suffix);

    since = model.generation;
    model.setMeta({ ...model.meta, assets: [] }, ['texts']);
    const removed = saved(await saveMap(model, model.edited(since), renamed.saved, deps));
    expect(removed.suffixes).not.toContain(suffix);
    expect(removed.saved.assets.size).toBe(0);
  });

  it('leaves out a listed asset nobody holds the bytes of, and writes it once they are there', async () => {
    const { model, first } = await storedFixture();
    const picture: Asset = { ...pictureOf(model), id: assetIdOf(new Uint8Array([9])) };
    const since = model.generation;
    model.setMeta({ ...model.meta, assets: [picture] }, ['texts']);
    const save = saved(await saveMap(model, model.edited(since), first.saved, DEPS));
    expect(save.assets.size).toBe(0);
    expect(save.suffixes.some((suffix) => suffix.startsWith('.asset-'))).toBe(false);

    const file = { type: 'image/png' as const, bytes: PNG };
    const later = saved(await saveMap(model, [], save.saved, { ...DEPS, assetFile: () => file }));
    expect(later.documents.size).toBe(0);
    expect([...later.assets.values()]).toEqual([PNG]);
  });

  it('saves a script the content cannot lower as a draft, listed without seats', async () => {
    const model = openMapModel(openedFixture().map);
    const save = saved(await saveMap(model, [], null, { ...DEPS, content: { tribes: [], jobs: [] } }));
    expect(save.documents.size).toBe(MAIN.length + SUB.length);
    expect(save.index.players).toBeUndefined();
    expect(save.index.fingerprint).toBe(save.saved.fingerprint);
  });

  it('lists the version the stored map names, changed once a later save writes', async () => {
    const { model, first } = await storedFixture();
    expect(first.index.version).toBeUndefined();
    const named = saved(await saveMap(model, [], first.saved, { ...DEPS, named: { label: '4.0' } }));
    expect(named.index.version).toEqual({ label: '4.0', changed: false });
    const since = model.generation;
    raise(model, null, 30);
    const later = saved(await saveMap(model, model.edited(since), named.saved, DEPS));
    expect(later.index.version).toEqual({ label: '4.0', changed: true });
  });

  it('keeps a stored map it does not change as it is', async () => {
    const { model, first } = await storedFixture();
    const since = model.generation;
    raise(model, null, 30);
    raise(model, null, 40);
    const last: SavedMap = first.saved;
    expect(await saveMap(model, model.edited(since), last, DEPS)).toBeNull();
  });
  it("keeps a terrain preview the meta document does not list, named as the map's picture until the author gives one", async () => {
    const { model, first } = await storedFixture();
    const bytes = new Uint8Array([...PNG, 4]);
    const suffix = `.asset-${assetIdOf(bytes)}.png` as MapFileSuffix;
    const preview = { type: 'image/png' as const, bytes };
    const baked = saved(await saveMap(model, [], first.saved, { ...DEPS, preview }));
    expect([...baked.assets]).toEqual([[suffix, bytes]]);
    expect(baked.documents.size).toBe(0);
    expect(baked.suffixes).toContain(suffix);
    expect(baked.saved).toMatchObject({ preview: suffix, assets: new Set() });
    expect(baked.index.picture).toBe(assetIdOf(bytes));
    // The same preview again, or none brought, writes nothing.
    expect(await saveMap(model, [], baked.saved, { ...DEPS, preview })).toBeNull();
    expect(await saveMap(model, [], baked.saved, DEPS)).toBeNull();

    const own = pictureOf(model);
    const since = model.generation;
    model.setMeta({ ...model.meta, assets: [own], picture: own.id }, ['texts']);
    const pictured = saved(
      await saveMap(model, model.edited(since), baked.saved, {
        ...DEPS,
        assetFile: model.assetFiles.get,
        preview,
      }),
    );
    expect(pictured.suffixes).not.toContain(suffix);
    expect(pictured.saved.preview).toBeUndefined();
    expect(pictured.index.picture).toBe(own.id);
  });
});
