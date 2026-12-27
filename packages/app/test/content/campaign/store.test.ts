import { type CampaignStore, campaignStore } from '@open-northland/content/campaign/store';
import type { CampaignDocument, MapAssetFile } from '@open-northland/map-format';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const OLD_PICTURE = '0123456789abcdef';
const NEW_PICTURE = 'fedcba9876543210';
const file = (byte: number): MapAssetFile => ({ type: 'image/png', bytes: Uint8Array.of(byte) });
const NO_PICTURES = new Map<string, MapAssetFile>();

function campaign(revision: number, asset: string, id = 'north'): CampaignDocument {
  return {
    header: { document: 'campaign', format: 1, campaign: id },
    identity: { revision, saved: { release: '0.10.0', at: '2026-12-27T12:00:00Z' } },
    title: { pol: `Wyprawa ${revision}` },
    language: 'pol',
    picture: { kind: 'own', asset },
    missions: [],
    assets: [{ id: asset, type: 'image/png', bytes: 1, width: 1, height: 1 }],
  };
}

describe('the store of campaigns', () => {
  let store: CampaignStore;
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
    const opened = campaignStore();
    if (opened === null) throw new Error('no store');
    store = opened;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('saves over the revision it was made from, dropping a picture the campaign shows no more', async () => {
    expect(await store.put(campaign(1, OLD_PICTURE), new Map([[OLD_PICTURE, file(1)]]), null)).toBe('stored');
    expect(
      await store.put(campaign(2, NEW_PICTURE), new Map([[NEW_PICTURE, file(2)]]), campaign(1, OLD_PICTURE)),
    ).toBe('stored');
    expect((await store.list()).campaigns).toEqual([campaign(2, NEW_PICTURE)]);
    expect(await store.picture('north', OLD_PICTURE)).toBeNull();
    expect(await store.picture('north', NEW_PICTURE)).toEqual(file(2));
  });

  it('never writes over a campaign another window saved meanwhile', async () => {
    await store.put(campaign(1, OLD_PICTURE), new Map([[OLD_PICTURE, file(1)]]), null);
    await store.put(campaign(2, OLD_PICTURE), NO_PICTURES, campaign(1, OLD_PICTURE));
    const mine = campaign(1, OLD_PICTURE);
    expect(await store.put(campaign(2, NEW_PICTURE), new Map([[NEW_PICTURE, file(2)]]), mine)).toBe(
      'changed',
    );
    // Another device's copy may stand at the same revision.
    const copy = { ...campaign(2, OLD_PICTURE), title: { pol: 'Kopia' } };
    expect(await store.put(campaign(3, OLD_PICTURE), NO_PICTURES, copy)).toBe('changed');
    expect(await store.put(campaign(1, NEW_PICTURE), new Map([[NEW_PICTURE, file(2)]]), null)).toBe(
      'changed',
    );
    expect((await store.list()).campaigns).toEqual([campaign(2, OLD_PICTURE)]);
    expect(await store.picture('north', OLD_PICTURE)).toEqual(file(1));
  });

  it('keeps a campaign of a newer format whole, listed apart and never written over', async () => {
    await store.put(campaign(1, OLD_PICTURE), new Map([[OLD_PICTURE, file(1)]]), null);
    const later = { header: { document: 'campaign', format: 99, campaign: 'north' }, seasons: ['winter'] };
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('open-northland-campaigns');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const txn = db.transaction('documents', 'readwrite');
    txn.objectStore('documents').put(later, 'north');
    await new Promise<void>((resolve) => {
      txn.oncomplete = () => resolve();
    });
    db.close();
    expect(await store.list()).toEqual({ campaigns: [], unread: ['north'] });
    expect(await store.put(campaign(2, OLD_PICTURE), NO_PICTURES, campaign(1, OLD_PICTURE))).toBe('changed');
    expect(await store.kept('north')).toEqual({
      document: later,
      pictures: new Map([[OLD_PICTURE, file(1)]]),
    });
  });

  it('writes nothing of a campaign whose picture is neither brought nor held', async () => {
    const first = campaign(1, OLD_PICTURE);
    await store.put(first, new Map([[OLD_PICTURE, file(1)]]), null);
    expect(await store.put(campaign(2, NEW_PICTURE), NO_PICTURES, first)).toBe('failed');
    expect((await store.list()).campaigns).toEqual([first]);
    expect(await store.picture('north', OLD_PICTURE)).toEqual(file(1));
  });

  it('removes a campaign with its pictures and leaves the others', async () => {
    await store.put(campaign(1, OLD_PICTURE), new Map([[OLD_PICTURE, file(1)]]), null);
    await store.put(campaign(1, OLD_PICTURE, 'south'), new Map([[OLD_PICTURE, file(3)]]), null);
    expect(await store.remove('north')).toBe(true);
    expect((await store.list()).campaigns.map(({ header }) => header.campaign)).toEqual(['south']);
    expect(await store.kept('north')).toBeNull();
    expect(await store.picture('south', OLD_PICTURE)).toEqual(file(3));
  });
});
