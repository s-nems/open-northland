import { type CampaignStore, campaignStore } from '@open-northland/content/campaign/store';
import type { CampaignDocument } from '@open-northland/map-format';
import { campaignZip, readCampaignZip } from '@open-northland/map-import/campaign-zip';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newCampaign, saved, titled, withMission } from '../../src/campaigns/draft.js';
import { type CampaignImportDeps, exportCampaign, importCampaign } from '../../src/campaigns/files.js';
import type { ImportOutcome, LibraryClient } from '../../src/library/client.js';
import type { HeldMap, ImportedMap, ImportWay } from '../../src/library/protocol.js';
import { MADE, PACK, SAVED } from '../save/support.js';

const FIRST = '3f2a1b0c-9d8e-4f7a-8b6c-5d4e3f2a1b0c';
const SECOND = '0c1b2a3f-4e5d-4c6b-9a8f-7e9d0c1b2a3f';
const NORTH = '7c6b5a49-3827-4160-9f8e-7d6c5b4a3928';
const SHIPPED = 'saracen_1';
const CATALOGUE = 'from_the_catalogue';

const campaign: CampaignDocument = [FIRST, SECOND, SHIPPED].reduce(
  withMission,
  newCampaign({
    id: NORTH,
    made: MADE,
    language: 'pol',
    title: 'Wyprawa',
    picture: { kind: 'game', campaign: 'asgard' },
  }),
);
const zipOf = (map: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(map);
const file = (of: CampaignDocument = campaign): Blob =>
  new Blob([
    campaignZip({
      campaign: of,
      pictures: new Map(),
      maps: new Map([
        [FIRST, zipOf(FIRST)],
        [SECOND, zipOf(SECOND)],
      ]),
    }),
  ]);

/** A library that answers a map's first read with what `first` says of it, and takes every replace. */
function library(first: (map: string) => ImportOutcome) {
  const reads: [string, ImportWay['kind']][] = [];
  const worker: Pick<LibraryClient, 'importZip'> = {
    async importZip(zip, way) {
      const map = await zip.text();
      reads.push([map, way.kind]);
      return way.kind === 'own' ? first(map) : taken(map);
    },
  };
  return { reads, worker };
}
const taken = (mapId: string): ImportOutcome => ({
  kind: 'imported',
  map: { mapId } as unknown as ImportedMap,
});
const held = (mapId: string, verdict: HeldMap['comparison']['verdict']): ImportOutcome => ({
  kind: 'held',
  held: {
    mapId,
    title: {},
    revision: 'r1',
    comparison: { verdict } as HeldMap['comparison'],
    replaceable: true,
    binned: false,
  },
});

describe('a campaign’s file', () => {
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
  const deps = (
    worker: Pick<LibraryClient, 'importZip'>,
    more: Partial<CampaignImportDeps> = {},
  ): CampaignImportDeps => ({
    store,
    worker,
    copyStamp: () => ({ id: FIRST, made: MADE, pack: PACK }),
    openMapId: () => null,
    replaceCampaign: async () => false,
    replaceMaps: async () => false,
    ...more,
  });

  it('brings the author’s maps, and names the missions another device will lack', async () => {
    await store.put(withMission(campaign, CATALOGUE), new Map(), null);
    const written = await exportCampaign(NORTH, {
      store,
      worker: {
        exportZip: async (map) => (map === FIRST ? { kind: 'zip', zip: zipOf(map) } : { kind: 'failed' }),
      },
      own: (map) => map === FIRST || map === SECOND,
      ships: (map) => map === SHIPPED,
    });
    if (written === null || written === 'tooLarge') throw new Error('not written');
    expect(written.without).toEqual([SECOND, CATALOGUE]);
    const read = await readCampaignZip(written.zip);
    expect(read.ok && [...read.maps.keys()]).toEqual([FIRST]);
  });

  it('takes new maps and asks once about the differing ones, leaving an identical map alone', async () => {
    const { reads, worker } = library((map) => (map === FIRST ? held(map, 'identical') : held(map, 'older')));
    const replaceMaps = vi.fn(async () => true);
    const outcome = await importCampaign(file(), deps(worker, { replaceMaps }));
    expect(outcome).toEqual({ kind: 'loaded', campaign, failed: [], openKept: null });
    expect(replaceMaps).toHaveBeenCalledOnce();
    expect(reads).toEqual([
      [FIRST, 'own'],
      [SECOND, 'own'],
      [SECOND, 'replace'],
    ]);
    expect((await store.list()).campaigns).toEqual([campaign]);
  });

  it('never replaces the map open in the editor, and names a map the library refused', async () => {
    const { reads, worker } = library((map) =>
      map === FIRST ? held(map, 'newer') : { kind: 'refused', failure: { kind: 'assets' } },
    );
    const outcome = await importCampaign(file(), deps(worker, { openMapId: () => FIRST }));
    expect(outcome).toMatchObject({ kind: 'loaded', failed: [SECOND], openKept: FIRST });
    expect(reads.map(([, way]) => way)).toEqual(['own', 'own']);
  });

  it('puts a held campaign aside only when the author says so, and before any map', async () => {
    const mine = saved(titled(campaign, 'pol', 'Moja'), SAVED);
    await store.put(mine, new Map(), null);
    const { reads, worker } = library(taken);
    expect(await importCampaign(file(), deps(worker))).toEqual({ kind: 'cancelled' });
    expect(reads).toEqual([]);
    expect((await store.list()).campaigns).toEqual([mine]);
    await importCampaign(file(), deps(worker, { replaceCampaign: async () => true }));
    expect((await store.list()).campaigns).toEqual([campaign]);
  });

  it('refuses a file under the id of a campaign the game ships, whose progress it would share', async () => {
    const { reads, worker } = library(taken);
    const disguised = { ...campaign, header: { ...campaign.header, campaign: 'asgard' } };
    expect(await importCampaign(file(disguised), deps(worker))).toEqual({ kind: 'refused', why: 'invalid' });
    expect(reads).toEqual([]);
    expect((await store.list()).campaigns).toEqual([]);
  });

  it('refuses a file that is no campaign without touching the library', async () => {
    const { reads, worker } = library(taken);
    expect(await importCampaign(new Blob(['no zip']), deps(worker))).toEqual({
      kind: 'refused',
      why: 'noCampaign',
    });
    expect(reads).toEqual([]);
  });
});
