import { afterEach, expect, it, vi } from 'vitest';
import { mapBriefingPictures } from '../../../src/content/map-source/briefing-pictures.js';
import * as mapSources from '../../../src/content/map-source/sources.js';
import { briefingDocument, catalogEntry } from '../../support/catalog-maps.js';

afterEach(() => vi.restoreAllMocks());

const ASSET = '0123456789abcdef';
const OTHER = 'fedcba9876543210';
const picture = (asset: string) => ({ kind: 'picture', file: `${asset}.png`, width: 3, height: 2 }) as const;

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
  vi.spyOn(mapSources, 'findMapSource').mockResolvedValue({
    entry: map.index,
    catalog: { entryId: entry.id, fingerprint: map.fingerprint, irVersion: entry.conversion.irVersion },
    stale: false,
    fetch: fetchFile,
  });
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  const pictures = await mapBriefingPictures(map.mapId, briefing);
  const url = pictures.url(picture(ASSET).file);
  expect(url).toMatch(/^blob:/);
  expect(fetchFile).toHaveBeenCalledExactlyOnceWith(`/maps/${map.mapId}.asset-${ASSET}.png`);
  pictures.dispose();
  expect(revoke).toHaveBeenCalledExactlyOnceWith(url);
});

/** A map the content tree ships: its listing row, served from the page origin. */
async function shippedSource(): Promise<mapSources.MapSource> {
  const entry = catalogEntry('cn-shipped');
  const index = entry.conversion?.verdict === 'ok' ? entry.conversion.maps[0]?.index : undefined;
  if (index === undefined) throw new Error('fixture');
  return { entry: index, stale: false, fetch: async () => new Response(null, { status: 404 }) };
}

it('shows a shipped map`s page pictures from its served assets and any other picture as the history book`s', async () => {
  const briefing = briefingDocument('wyspa', [
    { id: 'pg0', label: 'Strona 0', converted: { pol: [picture(OTHER)] } },
    { id: 'pg1', label: 'Strona 1', layout: [{ kind: 'picture', asset: ASSET }] },
  ]);
  const pictures = await mapBriefingPictures('wyspa', briefing, shippedSource);
  expect(pictures.url(picture(OTHER).file)).toBe(`/maps/wyspa.asset-${OTHER}.png`);
  expect(pictures.url(picture(ASSET).file)).toBe(`/maps/wyspa.asset-${ASSET}.png`);
  expect(pictures.url('mythology_01.png')).toBe('/gui/hypertext/mythology_01.png');
});

it('shows no page picture for a copy without a store, as a room guest holds, and still the history book`s', async () => {
  const briefing = briefingDocument('wyspa', [
    { id: 'pg0', label: 'Strona 0', converted: { pol: [picture(OTHER)] } },
  ]);
  const pictures = await mapBriefingPictures('wyspa', briefing, async () => null);
  expect(pictures.url(picture(OTHER).file)).toBeNull();
  expect(pictures.url('mythology_01.png')).toBe('/gui/hypertext/mythology_01.png');
});
