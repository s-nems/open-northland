import { type CampaignStore, campaignStore } from '@open-northland/content/campaign/store';
import { type CampaignDocument, MetaDocument } from '@open-northland/map-format';
import { campaignZip, readCampaignZip } from '@open-northland/map-import/campaign-zip';
import { mapZip } from '@open-northland/map-import/map-zip';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { committedMap } from '../../../map-format/test/support/committed-map.js';
import { newCampaign, saved, titled, withMission } from '../../src/campaigns/draft.js';
import { type CampaignImportDeps, exportCampaign, importCampaign } from '../../src/campaigns/files.js';
import { loadCampaignFile } from '../../src/campaigns/load-file.js';
import { loadEditorMessages } from '../../src/i18n/index.js';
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
      return way.kind === 'mission' ? first(map) : taken(map);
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
      [FIRST, 'mission'],
      [SECOND, 'mission'],
      [SECOND, 'replace'],
    ]);
    expect((await store.list()).campaigns).toEqual([campaign]);
  });

  it('never replaces the map open in the editor, and names a map the library refused', async () => {
    const { reads, worker } = library((map) =>
      map === FIRST ? held(map, 'newer') : { kind: 'refused', failure: { kind: 'assets' } },
    );
    const outcome = await importCampaign(file(), deps(worker, { openMapId: () => FIRST }));
    const failed = [{ map: SECOND, title: null, failure: { kind: 'assets' } }];
    expect(outcome).toMatchObject({ kind: 'loaded', failed, openKept: FIRST });
    expect(reads.map(([, way]) => way)).toEqual(['mission', 'mission']);
  });

  it('puts a held campaign aside only when the author says so, and before any map', async () => {
    const mine = saved(titled(campaign, 'pol', 'Moja'), SAVED);
    await store.put(mine, new Map(), null);
    const { reads, worker } = library(taken);
    expect(await importCampaign(file(), deps(worker))).toEqual({ kind: 'cancelled' });
    expect(reads).toEqual([]);
    expect((await store.list()).campaigns).toEqual([mine]);
    const replaceCampaign = vi.fn(async () => true);
    await importCampaign(file(), deps(worker, { replaceCampaign }));
    expect((await store.list()).campaigns).toEqual([campaign]);
    expect(replaceCampaign).toHaveBeenCalledWith(mine, campaign);
    // The same campaign again is no choice to make.
    expect(await importCampaign(file(), deps(worker))).toMatchObject({ kind: 'loaded' });
  });

  it('says that maps went in when the campaign itself was refused, or a map broke the worker', async () => {
    const put = vi.spyOn(store, 'put').mockResolvedValue('full');
    const { worker } = library(taken);
    expect(await importCampaign(file(), deps(worker))).toEqual({
      kind: 'refused',
      why: 'full',
      mapsTaken: true,
    });
    put.mockRestore();
    const broken = { importZip: vi.fn().mockRejectedValue(new Error('the worker ended')) };
    expect(await importCampaign(file(), deps(broken))).toMatchObject({
      kind: 'loaded',
      failed: [
        { map: FIRST, failure: { kind: 'failed' } },
        { map: SECOND, failure: { kind: 'failed' } },
      ],
    });
  });

  it('leaves a held campaign this build does not read, and writes it out saying it holds no map', async () => {
    const later = { ...campaign, header: { ...campaign.header, format: 99 } };
    vi.spyOn(store, 'kept').mockResolvedValue({ document: later, pictures: new Map() });
    const { reads, worker } = library(taken);
    expect(await importCampaign(file(), deps(worker))).toMatchObject({ kind: 'refused', why: 'heldUnread' });
    expect(reads).toEqual([]);
    const written = await exportCampaign(NORTH, {
      store,
      worker: { exportZip: vi.fn() },
      own: () => true,
      ships: () => false,
    });
    expect(written).toMatchObject({ without: 'all' });
  });

  it('names a map that found no room by its own title, and says why', async () => {
    const words = await loadEditorMessages('eng');
    const { worker } = library((map) =>
      map === FIRST ? taken(map) : { kind: 'refused', failure: { kind: 'full', where: 'disk', needs: 1 } },
    );
    const short = { ...campaign, missions: campaign.missions.slice(0, 2) };
    const committed = MetaDocument.parse(JSON.parse(committedMap().texts.get('.meta.json') ?? ''));
    const meta = { ...committed, header: { ...committed.header, map: SECOND } };
    const maps = new Map([
      [FIRST, zipOf(FIRST)],
      [SECOND, mapZip(SECOND, new Map([['.meta.json', new TextEncoder().encode(JSON.stringify(meta))]]))],
    ]);
    const blob = new Blob([campaignZip({ campaign: short, pictures: new Map(), maps })]);
    const { store: _, ...rest } = deps(worker);
    const loaded = await loadCampaignFile(blob, {
      ...rest,
      store,
      words,
      language: 'pol',
      scale: () => 1,
      ended: () => false,
      loaded: words.campaigns.loaded,
    });
    const title = Object.values(meta.title)[0] ?? '';
    expect(loaded).toEqual({ kind: 'loaded', text: expect.stringContaining(title) });
    expect(loaded).toEqual({ kind: 'loaded', text: expect.stringMatching(/room|space/i) });
  });

  it('refuses a file under the id of a campaign the game ships, whose progress it would share', async () => {
    const { reads, worker } = library(taken);
    const disguised = { ...campaign, header: { ...campaign.header, campaign: 'asgard' } };
    expect(await importCampaign(file(disguised), deps(worker))).toEqual({
      kind: 'refused',
      why: 'invalid',
      mapsTaken: false,
    });
    expect(reads).toEqual([]);
    expect((await store.list()).campaigns).toEqual([]);
  });

  it('refuses a file that is no campaign without touching the library', async () => {
    const { reads, worker } = library(taken);
    expect(await importCampaign(new Blob(['no zip']), deps(worker))).toEqual({
      kind: 'refused',
      why: 'noCampaign',
      mapsTaken: false,
    });
    expect(reads).toEqual([]);
  });
});
