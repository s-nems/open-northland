import { assetSuffix, type MapAssetFile } from '@open-northland/data/map-format';
import type { MapModel } from '@open-northland/editor/model';
import { openMapModel } from '@open-northland/editor/model';
import type { RgbaImage } from '@open-northland/formats/image';
import { encodePng } from '@open-northland/formats/png';
import { readMapZip } from '@open-northland/map-import/map-zip';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_NAMES } from '../../../../../editor/test/fixtures/map.js';
import type { InstalledMapRecord } from '../../../../src/content/map-source/installed.js';
import { storedMapZip } from '../../../../src/entries/editor/library/map-file.js';
import { storedPreview } from '../../../../src/entries/editor/save/preview.js';
import { COPY_ID, copiedModel, directLink, saverOf, storedMap, watchedStorage } from './support.js';

const STROKE = { name: { key: 'heightStroke', params: {} }, stage: 'terrain' } as const;
const OPAQUE = 255;

const encode = async (image: RgbaImage): Promise<MapAssetFile> => ({
  type: 'image/png',
  bytes: await encodePng(image),
});

/** A saver over a fresh library whose every bake draws one pixel, a shade further each time. */
function bakingSaver(model: MapModel) {
  const { open, storage } = watchedStorage();
  const { store } = open();
  let bakes = 0;
  const preview = async (): Promise<RgbaImage> => {
    bakes += 1;
    return { width: 1, height: 1, rgba: new Uint8Array([bakes, 0, 0, OPAQUE]) };
  };
  const saver = saverOf(model, false, () => directLink(open, encode), { preview });
  const record = async (): Promise<InstalledMapRecord> => {
    const found = (await store.list()).find((item) => item.mapId === COPY_ID);
    if (found === undefined) throw new Error('the library holds no map');
    return found;
  };
  return { store, storage, open, saver, record, bakes: () => bakes };
}

function raise(model: MapModel): void {
  const edit = model.editTerrain(null);
  edit.set('elevation', 0, 1 + (model.main.terrain.lanes.elevation[0] ?? 0));
  edit.finish(STROKE);
}

describe("an editor map's terrain preview", () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is baked at the first save and again for the main terrain only, and shows as the map row picture', async () => {
    const model = copiedModel();
    const { store, saver, record, bakes } = bakingSaver(model);
    await saver.save();
    const first = await record();
    const kept = storedPreview(first, model.meta.assets);
    expect(kept?.suffix).toBe(assetSuffix({ id: first.index.picture ?? '', type: 'image/png' }));
    expect(await store.pictureUrl(first)).toMatch(/^blob:/);

    model.setMeta({ ...model.meta, title: { pol: 'Wąwóz' } }, ['texts']);
    await saver.save();
    expect(bakes()).toBe(1);
    expect((await record()).index.picture).toBe(first.index.picture);

    raise(model);
    await saver.save();
    expect(bakes()).toBe(2);
    const raised = await record();
    expect(raised.index.picture).not.toBe(first.index.picture);
    expect(raised.suffixes).not.toContain(kept?.suffix);
  });

  it('is kept by a later session that saves without baking one', async () => {
    const { storage, open, saver, record } = bakingSaver(copiedModel());
    await saver.save();
    const first = await record();
    const reopened = openMapModel((await storedMap(storage, COPY_ID)).map);
    const later = saverOf(reopened, true, () => directLink(open, encode));
    reopened.setMeta({ ...reopened.meta, title: { pol: 'Wąwóz' } }, ['texts']);
    expect((await later.save()).saved).toBe(true);
    const kept = await record();
    expect(kept.index.picture).toBe(first.index.picture);
    expect(storedPreview(kept, reopened.meta.assets)).toEqual(storedPreview(first, reopened.meta.assets));
  });

  it('stays out of the file the library exports', async () => {
    const model = copiedModel();
    const { store, saver, record } = bakingSaver(model);
    await saver.save();
    const stored = await record();
    const zip = await storedMapZip(store, stored, CONTENT_NAMES);
    if (!(zip instanceof Uint8Array)) throw new Error('no zip was written');
    const read = await readMapZip(zip);
    expect(read.ok && read.assets.size).toBe(0);
    expect(stored.suffixes.some((suffix) => suffix.startsWith('.asset-'))).toBe(true);
  });
});
