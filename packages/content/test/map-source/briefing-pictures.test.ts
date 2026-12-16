import { afterEach, expect, it, vi } from 'vitest';
import { mapBriefingPictures } from '../../src/map-source/briefing-pictures.js';
import { mapFileSource } from '../../src/map-source/sources.js';
import { briefingDocument, catalogEntry } from '../support/catalog-maps.js';

afterEach(() => vi.restoreAllMocks());

const ASSET = '0123456789abcdef';
const OTHER = 'fedcba9876543210';
const picture = (asset: string) => ({ kind: 'picture', asset }) as const;
const listed = (id: string, type: 'image/png' | 'image/webp') => ({
  id,
  type,
  bytes: 1,
  width: 3,
  height: 2,
});

it('resolves installed catalogue pictures to owned blob URLs and releases them with the presentation', async () => {
  const entry = catalogEntry('cn-picture');
  if (entry.conversion?.verdict !== 'ok') throw new Error('fixture');
  const map = entry.conversion.maps[0];
  if (map === undefined) throw new Error('fixture');
  const briefing = briefingDocument(map.mapId, [
    { id: 'pg500', label: 'Strona 500', converted: { pol: [picture(ASSET), picture(ASSET)] } },
  ]);
  const fetchFile = vi.fn<typeof fetch>(
    async () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } }),
  );
  const files = mapFileSource({
    entry: map.index,
    catalog: {
      entryId: entry.id,
      fingerprint: map.fingerprint,
      irVersion: entry.conversion.irVersion,
      revision: crypto.randomUUID(),
    },
    stale: false,
    fetch: fetchFile,
  });
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  const pictures = await mapBriefingPictures(briefing, [listed(ASSET, 'image/png')], files);
  const url = pictures.url(`${ASSET}.png`);
  expect(url).toMatch(/^blob:/);
  expect(fetchFile).toHaveBeenCalledExactlyOnceWith(`/maps/${map.mapId}.asset-${ASSET}.png`);
  pictures.dispose();
  expect(revoke).toHaveBeenCalledExactlyOnceWith(url);
});

/** A map the content tree ships: its listing row, served from the page origin. */
function shippedSource() {
  const entry = catalogEntry('wyspa');
  const index = entry.conversion?.verdict === 'ok' ? entry.conversion.maps[0]?.index : undefined;
  if (index === undefined) throw new Error('fixture');
  return mapFileSource({
    entry: index,
    stale: false,
    fetch: async () => new Response(null, { status: 404 }),
  });
}

it('shows a shipped map`s page pictures from its served assets and any other picture as the history book`s', async () => {
  const briefing = briefingDocument('wyspa', [
    { id: 'pg0', label: 'Strona 0', converted: { pol: [picture(OTHER)] } },
    { id: 'pg1', label: 'Strona 1', layout: [{ kind: 'picture', asset: ASSET }] },
  ]);
  const assets = [listed(OTHER, 'image/png'), listed(ASSET, 'image/png')];
  const pictures = await mapBriefingPictures(briefing, assets, shippedSource());
  expect(pictures.url(`${OTHER}.png`)).toBe(`/maps/wyspa.asset-${OTHER}.png`);
  expect(pictures.url(`${ASSET}.png`)).toBe(`/maps/wyspa.asset-${ASSET}.png`);
  expect(pictures.url('mythology_01.png')).toBe('/gui/hypertext/mythology_01.png');
});

it('shows a WebP picture from its own file, on an editor page and on a converted one', async () => {
  const briefing = briefingDocument('wyspa', [
    { id: 'pg0', label: 'Strona 0', converted: { pol: [picture(OTHER)] } },
    { id: 'pg1', label: 'Strona 1', layout: [{ kind: 'picture', asset: ASSET }] },
  ]);
  const assets = [listed(OTHER, 'image/webp'), listed(ASSET, 'image/webp')];
  const pictures = await mapBriefingPictures(briefing, assets, shippedSource());
  expect(pictures.url(`${OTHER}.webp`)).toBe(`/maps/wyspa.asset-${OTHER}.webp`);
  expect(pictures.url(`${ASSET}.webp`)).toBe(`/maps/wyspa.asset-${ASSET}.webp`);
});

it('shows a film block`s poster from the map`s served picture', async () => {
  const film = { id: OTHER, type: 'video/webm', bytes: 1, poster: ASSET } as const;
  const briefing = briefingDocument('wyspa', [
    { id: 'pg1', label: 'Strona 1', layout: [{ kind: 'film', asset: OTHER }] },
  ]);
  const pictures = await mapBriefingPictures(briefing, [film, listed(ASSET, 'image/png')], shippedSource());
  expect(pictures.url(`${ASSET}.png`)).toBe(`/maps/wyspa.asset-${ASSET}.png`);
});

it('shows no page picture for a copy without a store, as a room guest holds, and still the history book`s', async () => {
  const briefing = briefingDocument('wyspa', [
    { id: 'pg0', label: 'Strona 0', converted: { pol: [picture(OTHER)] } },
  ]);
  const pictures = await mapBriefingPictures(briefing, [listed(OTHER, 'image/png')], null);
  expect(pictures.url(`${OTHER}.png`)).toBeNull();
  expect(pictures.url('mythology_01.png')).toBe('/gui/hypertext/mythology_01.png');
});
