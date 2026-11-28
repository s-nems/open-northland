import { ASSET_MAX_BYTES } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { fitPicture, type PictureEncoding, type PictureSides } from '../../src/assets/index.js';

/** Bytes a pixel of each file an encoder writes beside its PNG. */
interface Rates {
  readonly png: number;
  readonly lossless?: number;
  readonly lossy?: number;
}

/** An encoder whose files hold `rates` bytes a pixel, as a photograph's PNG holds many, and the sides
 *  it was asked for in turn. */
function encoder(rates: Rates) {
  const asked: PictureSides[] = [];
  const encode = async (sides: PictureSides) => {
    asked.push(sides);
    const file = (perPixel: number, lossy: boolean, type: PictureEncoding['type']): PictureEncoding => ({
      type,
      bytes: new Uint8Array(Math.ceil(sides.width * sides.height * perPixel)),
      lossy,
    });
    const others = [
      ...(rates.lossy === undefined ? [] : [file(rates.lossy, true, 'image/webp')]),
      ...(rates.lossless === undefined ? [] : [file(rates.lossless, false, 'image/webp')]),
    ];
    return [file(rates.png, false, 'image/png'), ...others] as const;
  };
  return { asked, encode };
}

const fitted = (rates: Rates, sides: PictureSides = { width: 64, height: 64 }) =>
  fitPicture(sides, encoder(rates).encode);

describe('fitPicture', () => {
  it('scales a picture to 1024 px on its longer side and steps down by a quarter until the PNG fits', async () => {
    const { asked, encode } = encoder({ png: 6 });
    const picture = await fitPicture({ width: 3000, height: 2000 }, encode);
    expect(asked).toEqual([
      { width: 1024, height: 683 },
      { width: 768, height: 512 },
      { width: 576, height: 384 },
    ]);
    expect(picture).toMatchObject({ type: 'image/png', width: 576, height: 384 });
    expect(picture.bytes.length).toBeLessThanOrEqual(ASSET_MAX_BYTES['image/png']);
  });

  it('writes a picture that fits as it is, at its own sides', async () => {
    const { asked, encode } = encoder({ png: 1 });
    expect(await fitPicture({ width: 300, height: 900 }, encode)).toMatchObject({ width: 300, height: 900 });
    expect(asked).toEqual([{ width: 300, height: 900 }]);
  });

  it('keeps a photograph at 1024 px as lossy WebP where its PNG would have to shrink', async () => {
    const { asked, encode } = encoder({ png: 6, lossless: 4, lossy: 0.5 });
    const picture = await fitPicture({ width: 3000, height: 2000 }, encode);
    expect(asked).toEqual([{ width: 1024, height: 683 }]);
    expect(picture).toMatchObject({ type: 'image/webp', width: 1024, height: 683 });
    expect(picture.bytes.length).toBe(Math.ceil(1024 * 683 * 0.5));
  });

  it('keeps a drawing lossless where the lossy file is not far smaller, as the smaller of PNG and WebP', async () => {
    const drawing = await fitted({ png: 2, lossless: 1, lossy: 0.9 });
    expect(drawing).toMatchObject({ type: 'image/webp' });
    expect(drawing.bytes.length).toBe(64 * 64);
    expect((await fitted({ png: 1, lossless: 2, lossy: 0.9 })).type).toBe('image/png');
    expect((await fitted({ png: 1, lossless: 1 })).type).toBe('image/png');
    // Half the smallest lossless file is lossy enough.
    expect((await fitted({ png: 2, lossless: 1, lossy: 0.5 })).bytes.length).toBe((64 * 64) / 2);
  });
});
