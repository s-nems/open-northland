import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_FORMAT_VERSION,
  type CampaignDocument,
  readCampaignDocument,
  writeCampaignDocument,
} from '../src/index.js';

const PICTURE = '0123456789abcdef';
const campaign = {
  header: { document: 'campaign', format: 1, campaign: 'north_sea' },
  identity: { revision: 1, saved: { release: '0.10.0', at: '2026-12-27T12:00:00Z' } },
  title: { pol: 'Morze Północne', eng: 'The North Sea' },
  author: { name: 'StachuMMV' },
  language: 'pol',
  picture: { kind: 'game', campaign: 'asgard' },
  missions: [
    { map: 'valley', title: { pol: 'Dolina' }, x: 0, y: 10_000 },
    { map: 'coast', x: 5000, y: 5000, way: [{ x: 2500, y: 4000 }] },
  ],
  assets: [],
} satisfies CampaignDocument;
const png = { id: PICTURE, type: 'image/png', bytes: 100, width: 10, height: 10 };
const refusal = (document: unknown) => {
  const read = readCampaignDocument(document);
  return read.ok ? 'read' : read.refusal;
};

/** Released players' campaigns are read by every later release: a change here follows
 *  CAMPAIGN-FORMAT.md "Changing the format". */
describe('the campaign document', () => {
  it('writes and reads back the same campaign, whatever order its fields came in', () => {
    const { missions, ...rest } = campaign;
    const text = writeCampaignDocument({ missions, ...rest });
    expect(text).toBe(writeCampaignDocument(campaign));
    expect(readCampaignDocument(JSON.parse(text))).toEqual({ ok: true, campaign });
  });

  it('takes no map twice, no place off the picture and no title without its language', () => {
    expect(refusal({ ...campaign, missions: [campaign.missions[0], campaign.missions[0]] })).toBe('invalid');
    expect(refusal({ ...campaign, missions: [{ map: 'valley', x: 10_001, y: 0 }] })).toBe('invalid');
    expect(refusal({ ...campaign, title: { eng: 'The North Sea' } })).toBe('invalid');
    expect(refusal({ ...campaign, missions: [] })).toBe('read');
    // No route leads to the first mission.
    expect(refusal({ ...campaign, missions: [campaign.missions[1]] })).toBe('invalid');
  });

  it('lists every picture it shows, and pictures alone', () => {
    const own = { ...campaign, picture: { kind: 'own', asset: PICTURE } };
    expect(refusal(own)).toBe('invalid');
    expect(refusal({ ...own, assets: [png] })).toBe('read');
    expect(refusal({ ...campaign, logo: { pol: PICTURE } })).toBe('invalid');
    expect(refusal({ ...campaign, logo: { pol: PICTURE }, assets: [png] })).toBe('read');
    const sound = { id: PICTURE, type: 'audio/ogg', bytes: 100 };
    expect(refusal({ ...campaign, assets: [sound] })).toBe('invalid');
  });

  it('tells a campaign of a newer format from a file that is none', () => {
    const header = { ...campaign.header, format: CAMPAIGN_FORMAT_VERSION + 1 };
    expect(refusal({ ...campaign, header, seasons: ['winter'] })).toBe('newer');
    expect(refusal({ ...campaign, seasons: ['winter'] })).toBe('invalid');
    expect(refusal(null)).toBe('invalid');
  });
});
