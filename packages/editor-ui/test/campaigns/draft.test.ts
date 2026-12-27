import { type CampaignDocument, readCampaignDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  missionTitled,
  newCampaign,
  placed,
  reordered,
  routed,
  saved,
  titled,
  withLogo,
  withMission,
  withOwnPicture,
  withoutMission,
} from '../../src/campaigns/draft.js';
import { MADE, SAVED } from '../save/support.js';

const picture = (id: string) => ({ id, type: 'image/png' as const, bytes: 10, width: 4, height: 4 });
const MAP_PICTURE = picture('0123456789abcdef');
const LOGO = picture('fedcba9876543210');

function campaign(...maps: string[]): CampaignDocument {
  const made = newCampaign({
    id: 'north',
    made: MADE,
    language: 'pol',
    title: 'Wyprawa',
    picture: { kind: 'game', campaign: 'asgard' },
  });
  return maps.reduce(withMission, made);
}
const maps = (of: CampaignDocument): string[] => of.missions.map(({ map }) => map);

describe('a campaign under the author’s hand', () => {
  it('takes each map once, in an order the author changes', () => {
    const three = campaign('a', 'b', 'c');
    expect(maps(withMission(three, 'b'))).toEqual(['a', 'b', 'c']);
    expect(maps(reordered(three, 'c', -1))).toEqual(['a', 'c', 'b']);
    expect(reordered(three, 'c', 1)).toBe(three);
    expect(maps(withoutMission(three, 'a'))).toEqual(['b', 'c']);
    const places = new Set(three.missions.map(({ x, y }) => `${x} ${y}`));
    expect(places.size).toBe(three.missions.length);
  });

  it('keeps a dragged point on the picture', () => {
    expect(placed(campaign('a'), 'a', { x: 0.25, y: 1.2 }).missions[0]).toMatchObject({ x: 2500, y: 10_000 });
  });

  it('leads a route through the author’s places until another mission comes before it', () => {
    const three = campaign('a', 'b', 'c');
    const laid = routed(routed(three, 'b', [{ x: 0.5, y: 0.1 }]), 'c', [{ x: 1.4, y: 0.2 }]);
    expect(laid.missions.map(({ way }) => way)).toEqual([
      undefined,
      [{ x: 5000, y: 1000 }],
      [{ x: 10_000, y: 2000 }],
    ]);
    expect(readCampaignDocument(laid)).toEqual({ ok: true, campaign: laid });
    expect(routed(laid, 'b', []).missions[1]).toEqual(three.missions[1]);
    const swapped = reordered(laid, 'b', -1);
    expect(swapped.missions.every(({ way }) => way === undefined)).toBe(true);
    expect(withoutMission(laid, 'a').missions.map(({ way }) => way)).toEqual([
      undefined,
      [{ x: 10_000, y: 2000 }],
    ]);
  });

  it('never loses the title of its own language, and gives a mission its map’s name back', () => {
    const one = campaign('a');
    expect(titled(one, 'pol', '  ')).toBe(one);
    const both = titled(one, 'eng', ' Voyage ');
    expect(both.title).toEqual({ pol: 'Wyprawa', eng: 'Voyage' });
    expect(titled(both, 'eng', '').title).toEqual({ pol: 'Wyprawa' });
    const named = missionTitled(one, 'a', 'pol', 'Start');
    expect(named.missions[0]?.title).toEqual({ pol: 'Start' });
    expect(missionTitled(named, 'a', 'pol', '').missions[0]).toEqual(one.missions[0]);
  });

  it('saves as a document that reads back, listing only the pictures it still shows', () => {
    const drawn = withLogo(withOwnPicture(campaign('a'), MAP_PICTURE), 'pol', LOGO);
    const written = saved(drawn, SAVED);
    expect(written.identity).toEqual({ revision: 2, saved: SAVED });
    expect(readCampaignDocument(written)).toEqual({ ok: true, campaign: written });
    expect(saved(withLogo(drawn, 'pol', null), SAVED).assets).toEqual([MAP_PICTURE]);
  });
});
