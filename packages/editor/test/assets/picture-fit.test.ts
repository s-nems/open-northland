import { ASSET_MAX_BYTES } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { fitPicture, type PictureSides } from '../../src/assets/index.js';

/** An encoder whose PNG holds `bytesPerPixel` bytes a pixel, as a photograph's does, and the sides it
 *  was asked for in turn. */
function photoEncoder(bytesPerPixel: number) {
  const asked: PictureSides[] = [];
  const encode = async (sides: PictureSides) => {
    asked.push(sides);
    return new Uint8Array(Math.ceil(sides.width * sides.height * bytesPerPixel));
  };
  return { asked, encode };
}

describe('fitPicture', () => {
  it('scales a picture to 1024 px on its longer side and steps down by a quarter until the PNG fits', async () => {
    const { asked, encode } = photoEncoder(6);
    const fitted = await fitPicture({ width: 3000, height: 2000 }, encode);
    expect(asked).toEqual([
      { width: 1024, height: 683 },
      { width: 768, height: 512 },
      { width: 576, height: 384 },
    ]);
    expect(fitted).toMatchObject({ width: 576, height: 384 });
    expect(fitted.png.length).toBeLessThanOrEqual(ASSET_MAX_BYTES['image/png']);
  });

  it('writes a picture that fits as it is, at its own sides', async () => {
    const { asked, encode } = photoEncoder(1);
    const fitted = await fitPicture({ width: 300, height: 900 }, encode);
    expect(asked).toEqual([{ width: 300, height: 900 }]);
    expect(fitted).toMatchObject({ width: 300, height: 900 });
  });
});
