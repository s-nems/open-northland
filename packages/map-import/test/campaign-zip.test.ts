import { encodePng } from '@open-northland/formats/png';
import type { CampaignDocument, MapAssetFile } from '@open-northland/map-format';
import { assetIdOf } from '@open-northland/map-format';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_DOCUMENT_FILE,
  campaignZip,
  holdsCampaign,
  keptCampaignZip,
  readCampaignZip,
} from '../src/campaign-zip.js';
import { DEFAULT_IMPORT_LIMITS } from '../src/limits.js';

const PNG = await encodePng({ width: 1, height: 1, rgba: Uint8Array.of(1, 2, 3, 255) });
const PICTURE = assetIdOf(PNG);
const FIRST = '3f2a1b0c-9d8e-4f7a-8b6c-5d4e3f2a1b0c';

const campaign: CampaignDocument = {
  header: { document: 'campaign', format: 1, campaign: '0c1b2a3f-4e5d-4c6b-9a8f-7e9d0c1b2a3f' },
  identity: { revision: 2, saved: { release: '0.10.0', at: '2026-12-27T12:00:00Z' } },
  title: { pol: 'Wyprawa' },
  language: 'pol',
  picture: { kind: 'own', asset: PICTURE },
  missions: [
    { map: FIRST, x: 2500, y: 5000 },
    { map: 'saracen_1', x: 7500, y: 5000 },
  ],
  assets: [{ id: PICTURE, type: 'image/png', bytes: PNG.length, width: 1, height: 1 }],
};
const pictures = new Map<typeof PICTURE, MapAssetFile>([[PICTURE, { type: 'image/png', bytes: PNG }]]);
const MAP_ZIP = Uint8Array.of(0x50, 0x4b, 1, 2);

/** The campaign's zip with `change` made to its entries. */
function rewritten(change: (entries: Record<string, Uint8Array>) => void): Uint8Array {
  const entries = unzipSync(campaignZip({ campaign, pictures, maps: new Map([[FIRST, MAP_ZIP]]) }));
  change(entries);
  return zipSync(entries);
}
const refusal = async (zip: Uint8Array) => {
  const read = await readCampaignZip(zip);
  return read.ok ? 'read' : read.refusal;
};

describe('a campaign zip', () => {
  it('reads back its document, pictures and the maps that travel with it, the same bytes each time', async () => {
    const files = { campaign, pictures, maps: new Map([[FIRST, MAP_ZIP]]) };
    const zip = campaignZip(files);
    expect(campaignZip(files)).toEqual(zip);
    expect(await readCampaignZip(zip)).toEqual({ ok: true, ...files });
  });

  it('reads a campaign whose folder was packed again, and no campaign of several', async () => {
    const again = (folders: readonly string[]) =>
      zipSync(
        Object.fromEntries(
          folders.flatMap((folder) =>
            Object.entries(unzipSync(rewritten(() => undefined))).map(([name, file]) => [
              `${folder}/${name}`,
              file,
            ]),
          ),
        ),
      );
    expect(await readCampaignZip(again(['saga']))).toEqual({
      ok: true,
      campaign,
      pictures,
      maps: new Map([[FIRST, MAP_ZIP]]),
    });
    expect(await refusal(again(['saga', 'edda']))).toBe('noCampaign');
    expect(await refusal(again(['..']))).toBe('noCampaign');
  });

  it('unpacks nothing the document does not name, however large', async () => {
    const bomb = new Uint8Array(DEFAULT_IMPORT_LIMITS.entryBytes + 1);
    const stray = rewritten((entries) => (entries['maps/stray.zip'] = bomb));
    expect(await refusal(stray)).toBe('read');
    expect(await refusal(rewritten((entries) => (entries[`maps/${FIRST}.zip`] = bomb)))).toBe('tooLarge');
  });

  it('leaves out a map no mission names and a picture the document does not list', async () => {
    const zip = rewritten((entries) => {
      entries['maps/stray.zip'] = MAP_ZIP;
      entries['campaign.asset-0123456789abcdef.png'] = PNG;
      entries['readme.txt'] = strToU8('hello');
    });
    const read = await readCampaignZip(zip);
    expect(read.ok && [...read.maps.keys(), ...read.pictures.keys()]).toEqual([FIRST, PICTURE]);
  });

  it('refuses a file without a campaign, a picture that is not the listed one, and broken text', async () => {
    expect(await refusal(strToU8('not a zip'))).toBe('noCampaign');
    expect(await refusal(rewritten((entries) => delete entries[CAMPAIGN_DOCUMENT_FILE]))).toBe('noCampaign');
    const picture = `campaign.asset-${PICTURE}.png`;
    expect(await refusal(rewritten((entries) => delete entries[picture]))).toBe('damaged');
    expect(await refusal(rewritten((entries) => (entries[picture] = PNG.slice(0, -1))))).toBe('damaged');
    expect(await refusal(rewritten((entries) => (entries[CAMPAIGN_DOCUMENT_FILE] = strToU8('{'))))).toBe(
      'damaged',
    );
  });

  it('tells a campaign’s file from a map’s by its document alone', async () => {
    const entries = unzipSync(rewritten(() => undefined));
    expect(await holdsCampaign(zipSync(entries))).toBe(true);
    // A broken document is still a campaign's, which its reader refuses in the player's words.
    expect(await holdsCampaign(zipSync({ [CAMPAIGN_DOCUMENT_FILE]: strToU8('{') }))).toBe(true);
    delete entries[CAMPAIGN_DOCUMENT_FILE];
    expect(await holdsCampaign(zipSync(entries))).toBe(false);
    expect(await holdsCampaign(strToU8('PK'))).toBe(false);
  });

  it('tells a newer format from no campaign, and keeps one it cannot read whole in a file', async () => {
    const document = { header: { document: 'campaign', format: 99, campaign: 'later' }, seasons: ['winter'] };
    const zip = keptCampaignZip(document, pictures);
    expect(await refusal(zip)).toBe('newer');
    const entries = unzipSync(zip);
    expect(JSON.parse(new TextDecoder().decode(entries[CAMPAIGN_DOCUMENT_FILE]))).toEqual(document);
    expect(entries[`campaign.asset-${PICTURE}.png`]).toEqual(PNG);
    expect(await refusal(keptCampaignZip({ title: 'x' }, new Map()))).toBe('invalid');
  });
});
