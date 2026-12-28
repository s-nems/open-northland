import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type Campaign, CampaignIndex, type MapsIndexEntry } from '@open-northland/data';
import { encodePng } from '@open-northland/formats/png';
import { assetIdOf, type CampaignDocument, MetaDocument } from '@open-northland/map-format';
import { campaignZip } from '@open-northland/map-import/campaign-zip';
import { mapZip } from '@open-northland/map-import/map-zip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  COMMITTED_MAP_ID,
  committedMap,
} from '../../../../packages/map-format/test/support/committed-map.js';
import { DATA_CAMPAIGNS_DIR } from '../../src/roots.js';
import {
  campaignMissionMap,
  packCampaignMissions,
  readPackCampaigns,
  writePackCampaigns,
} from '../../src/stages/pack-campaigns.js';
import { makeTempDir, type TempDir } from '../support/game-tree.js';

const PNG = await encodePng({ width: 1, height: 1, rgba: Uint8Array.of(1, 2, 3, 255) });
const FRAME = Uint8Array.of(7, 7);
const PICTURE = assetIdOf(PNG);
const EDITOR_ID = '3f2a1b0c-9d8e-4f7a-8b6c-5d4e3f2a1b0c';
const ORIGINAL = { id: 'asgard', order: 3, background: '/campaigns/asgard/map.png' } as unknown as Campaign;

const campaign: CampaignDocument = {
  header: { document: 'campaign', format: 1, campaign: 'back_to_the_past' },
  identity: { revision: 1, saved: { release: '0.10.0', at: '2026-12-27T12:00:00Z' } },
  title: { pol: 'Powrót', eng: 'Back' },
  author: { name: 'Joz' },
  language: 'pol',
  picture: { kind: 'own', asset: PICTURE },
  logo: { pol: PICTURE },
  missions: [
    { map: 'saracen_1', title: { pol: 'Pustynia' }, x: 2500, y: 5000 },
    { map: 'saracen_2', x: 7500, y: 5000, way: [{ x: 5000, y: 1000 }] },
  ],
  assets: [{ id: PICTURE, type: 'image/png', bytes: PNG.length, width: 1, height: 1 }],
};
const row = (id: string, name: MapsIndexEntry['name']): MapsIndexEntry =>
  ({ id, name, mapTypes: [2] }) as unknown as MapsIndexEntry;
const SARACEN = 4;
const ROWS = [
  {
    ...row('saracen_1', { pol: 'PDP : 01', eng: 'PDP : 01', ger: 'PDP : 01' }),
    players: [
      { hidden: true, claimable: true, tribeId: 1 },
      { hidden: false, claimable: true, tribeId: SARACEN },
    ] as MapsIndexEntry['players'],
  },
  row('saracen_2', { pol: 'Oaza', eng: 'Oasis' }),
];

describe('campaigns the pack carries in the campaign format', () => {
  let tmp: TempDir;
  let folder: string;
  beforeEach(async () => {
    tmp = await makeTempDir('pack-campaigns');
    folder = join(tmp.path, 'base', DATA_CAMPAIGNS_DIR);
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 'frame.png'), FRAME);
  });
  afterEach(() => tmp.cleanup());
  const put = (made: CampaignDocument, name = made.header.campaign, maps = new Map<string, Uint8Array>()) =>
    writeFile(
      join(folder, `${name}.zip`),
      campaignZip({
        campaign: made,
        pictures: new Map([[PICTURE, { type: 'image/png', bytes: PNG }]]),
        maps,
      }),
    );
  const read = () => readPackCampaigns({ data: join(tmp.path, 'base') });

  it('lists them after the original campaigns, with their pictures and the frame served', async () => {
    await put(campaign);
    const out = join(tmp.path, 'out');
    const written = await writePackCampaigns(out, 'campaigns', await read(), [ORIGINAL], ROWS);
    const index = CampaignIndex.parse({ version: 4, ...written });
    const picture = `/campaigns/back_to_the_past/presentation/asset-${PICTURE}.png`;
    expect(index.campaigns).toEqual([
      {
        id: 'back_to_the_past',
        order: 4,
        tribe: SARACEN,
        title: campaign.title,
        author: 'Joz',
        languages: ['pol', 'eng'],
        maps: [{ id: 'saracen_1' }, { id: 'saracen_2' }],
        stages: [
          { mapId: 'saracen_1', title: { pol: 'Pustynia' }, x: 0.25, y: 0.5 },
          {
            mapId: 'saracen_2',
            title: { pol: 'Oaza', eng: 'Oasis' },
            x: 0.75,
            y: 0.5,
            way: [{ x: 0.5, y: 0.1 }],
          },
        ],
        background: picture,
        framed: true,
        logo: { pol: picture },
        movies: {},
      },
    ]);
    expect(new Uint8Array(await readFile(join(out, picture)))).toEqual(PNG);
    expect(new Uint8Array(await readFile(join(out, index.frame ?? '')))).toEqual(FRAME);
  });

  it('refuses a mission the pack does not ship as a map of its own', async () => {
    await put(campaign);
    await expect(writePackCampaigns(tmp.path, 'campaigns', await read(), [], ROWS.slice(1))).rejects.toThrow(
      'mission saracen_1 is no map of its own the pack ships',
    );
  });

  it('refuses a campaign under an editor’s id or another name, or with maps inside', async () => {
    await put({ ...campaign, header: { ...campaign.header, campaign: EDITOR_ID } });
    await expect(read()).rejects.toThrow("has an editor's id");
    await tmp.cleanup();
    await mkdir(folder, { recursive: true });
    await put(campaign, 'other');
    await expect(read()).rejects.toThrow('is named back_to_the_past.zip');
    await tmp.cleanup();
    await mkdir(folder, { recursive: true });
    await put(campaign, undefined, new Map([['saracen_1', mapZip('saracen_1', new Map())]]));
    await expect(read()).rejects.toThrow('carries its maps');
  });

  it('refuses a stray file, a campaign without a mission, and an own picture without its frame', async () => {
    const stray = join(folder, 'notes.txt');
    await writeFile(stray, 'notes');
    await expect(read()).rejects.toThrow('noCampaign');
    await rm(stray);
    await put({ ...campaign, missions: [] });
    await expect(read()).rejects.toThrow('has no mission');
    await put(campaign);
    await rm(join(folder, 'frame.png'));
    await expect(read()).rejects.toThrow('frame.png is missing');
  });

  it('takes a mission out of the menus’ lists, in its row and its documents alike', async () => {
    await put(campaign);
    expect([...packCampaignMissions(await read())]).toEqual(['saracen_1', 'saracen_2']);
    const text = committedMap().texts.get('.meta.json');
    const committed = MetaDocument.parse(JSON.parse(text ?? ''));
    const { multiplayerOnly: _, ...listing } = committed.listing;
    const meta: MetaDocument = { ...committed, listing };
    expect(meta.header.map).toBe(COMMITTED_MAP_ID);
    const shipped = (own: MetaDocument) => ({
      documents: { meta: own } as Parameters<typeof campaignMissionMap>[0]['documents'],
      index: row(COMMITTED_MAP_ID, undefined),
    });
    const mission = campaignMissionMap(shipped(meta));
    expect(mission.documents.meta.listing.types).toEqual(['campaign']);
    expect(mission.index.mapTypes).toHaveLength(1);
    expect(mission.index.mapTypes).not.toEqual([2]);
    const versus = { ...meta, listing: { ...meta.listing, multiplayerOnly: true as const } };
    expect(() => campaignMissionMap(shipped(versus))).toThrow('several players only');
  });
});
