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

it('shows a shipped map`s pictures from its served assets', async () => {
  vi.spyOn(mapSources, 'findMapSource').mockResolvedValue(null);
  const briefing = briefingDocument('wyspa', [
    { id: 'pg0', label: 'Strona 0', converted: { pol: [picture(OTHER)] } },
  ]);
  const pictures = await mapBriefingPictures('wyspa', briefing);
  expect(pictures.url(picture(OTHER).file)).toBe(`/maps/wyspa.asset-${OTHER}.png`);
});
