import { afterEach, expect, it, vi } from 'vitest';
import { type GoodsManifest, loadGoodsManifest } from '../src/goods-gfx.js';

afterEach(() => vi.unstubAllGlobals());

it('asks for the goods manifest again after a fetch that failed, and keeps the one served', async () => {
  const MANIFEST: GoodsManifest = {
    indexedStem: 'ls_goods.indexed',
    previewStem: 'ls_goods.goods01',
    paletteLutStem: 'ls_goods.lut',
    palettes: ['goods01'],
    icons: {},
  };
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
  expect(await loadGoodsManifest()).toBeNull();
  vi.stubGlobal('fetch', async () => Response.json(MANIFEST));
  expect(await loadGoodsManifest()).toEqual(MANIFEST);
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
  expect(await loadGoodsManifest()).toEqual(MANIFEST);
});
