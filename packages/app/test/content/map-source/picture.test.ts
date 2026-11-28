import { encodePng } from '@open-northland/formats/png';
import { expect, it } from 'vitest';
import { wholeMapPicture } from '../../../src/content/map-source/picture.js';

it('refuses a picture without its signature, its image data or its end', async () => {
  const valid = await encodePng({ width: 1, height: 1, rgba: new Uint8Array([0, 0, 0, 255]) });
  expect(wholeMapPicture(valid)).toBe(true);
  expect(wholeMapPicture(valid.slice(0, 8))).toBe(false);
  expect(wholeMapPicture(valid.slice(0, -1))).toBe(false);
  const unsigned = valid.slice();
  unsigned[0] = 0;
  expect(wholeMapPicture(unsigned)).toBe(false);
});
