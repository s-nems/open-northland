import { afterEach, expect, it, vi } from 'vitest';
import { mapAssetPictures } from '../../src/map-source/asset-pictures.js';
import type { MapFileSource } from '../../src/map-source/files.js';

afterEach(() => vi.restoreAllMocks());

const ASSET = '0123456789abcdef';
const MAP_ID = '3f6b2c1d-8e4a-4b7f-9c2d-5a1e7f3b9d40';
const assets = [{ id: ASSET, type: 'image/webp', bytes: 1, width: 3, height: 2 }] as const;
/** A turn of the event loop, by which a read of a stored file has ended. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

it('shows a served map picture from its URL and a stored one from a blob read at the first ask', async () => {
  const served: MapFileSource = { mapId: MAP_ID, served: true, fetch: vi.fn<typeof fetch>() };
  expect(mapAssetPictures(assets, served).url(ASSET)).toContain(`${MAP_ID}.asset-${ASSET}.webp`);

  const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:picture');
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  const fetchFile = vi.fn<typeof fetch>(async () => new Response(new Uint8Array([1])));
  const stored = mapAssetPictures(assets, { mapId: MAP_ID, served: false, fetch: fetchFile });
  expect(stored.url(ASSET)).toBeNull();
  expect(stored.url(ASSET)).toBeNull();
  await settled();
  expect(fetchFile).toHaveBeenCalledTimes(1);
  expect(stored.url(ASSET)).toBe('blob:picture');
  stored.dispose();
  expect(create).toHaveBeenCalledTimes(1);
  expect(revoke).toHaveBeenCalledWith('blob:picture');
});

it('shows nothing for an asset the map lacks or a copy without files', () => {
  const fetchFile = vi.fn<typeof fetch>();
  expect(
    mapAssetPictures(assets, { mapId: MAP_ID, served: false, fetch: fetchFile }).url('ffffffffffffffff'),
  ).toBeNull();
  expect(mapAssetPictures(assets, null).url(ASSET)).toBeNull();
  expect(fetchFile).not.toHaveBeenCalled();
});
