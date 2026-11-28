import { describe, expect, it } from 'vitest';
import { type Asset, assetIdOf, MAX_PICTURE_SIDE } from '../../../src/map-format/assets.js';
import { assetRefusals } from '../../../src/map-format/validate/assets.js';
import {
  draft,
  IHDR_TYPE_AT,
  meta,
  PICTURE_SIDE,
  picture,
  pngHead,
  recording,
  refusalsOf,
} from './fixture.js';

describe('asset stage', () => {
  it('names an asset by the first 16 hex digits of the SHA-256 of its bytes', () => {
    // SHA-256 of the three bytes "abc" starts ba7816bf 8f01cfea (FIPS 180-4, appendix B.1).
    expect(assetIdOf(new TextEncoder().encode('abc'))).toBe('ba7816bf8f01cfea');
  });

  it('needs the file of every listed asset, with the listed length, and ignores an unlisted file', () => {
    const shown = picture(1);
    const spare = picture(2);
    const listed = meta({ assets: [shown.row], picture: shown.id });
    expect(
      refusalsOf(draft({ meta: listed, assets: { [shown.id]: shown.file, [spare.id]: spare.file } })),
    ).toEqual([]);
    expect(refusalsOf(draft({ meta: listed, assets: { [spare.id]: spare.file } }))).toEqual([
      'assets.missing @ meta assets.0',
    ]);
    const longer = meta({ assets: [{ ...shown.row, bytes: 17 }], picture: shown.id });
    expect(refusalsOf(draft({ meta: longer, assets: { [shown.id]: shown.file } }))).toEqual([
      'assets.wrongLength @ meta assets.0',
    ]);
  });

  it('says only that a cut file has the wrong length', () => {
    const shown = picture(1);
    const listed = meta({ assets: [shown.row], picture: shown.id });
    const cut = { type: shown.file.type, bytes: shown.file.bytes.slice(0, 4) };
    expect(refusalsOf(draft({ meta: listed, assets: { [shown.id]: cut } }))).toEqual([
      'assets.wrongLength @ meta assets.0',
    ]);
  });

  it('refuses a file whose bytes do not give its id', () => {
    const shown = picture(1);
    const other = picture(2);
    const listed = meta({ assets: [shown.row], picture: shown.id });
    expect(refusalsOf(draft({ meta: listed, assets: { [shown.id]: other.file } }))).toEqual([
      'assets.wrongHash @ meta assets.0',
    ]);
  });

  it('refuses a file of another type than listed, by its name or by how its bytes open', () => {
    const shown = picture(1);
    const listed = meta({ assets: [shown.row], picture: shown.id });
    const renamed = { type: 'audio/ogg' as const, bytes: shown.file.bytes };
    expect(refusalsOf(draft({ meta: listed, assets: { [shown.id]: renamed } }))).toEqual([
      'assets.wrongType @ meta assets.0',
    ]);
    // A recording's bytes listed and stored as a picture.
    const voice = recording(3);
    const mislabelled = meta({ assets: [{ ...shown.row, id: voice.id }], picture: voice.id });
    const stored = { type: 'image/png' as const, bytes: voice.file.bytes };
    expect(refusalsOf(draft({ meta: mislabelled, assets: { [voice.id]: stored } }))).toEqual([
      'assets.wrongType @ meta assets.0',
    ]);
  });

  it('refuses a picture whose header gives other sides than listed or a side past the cap', () => {
    /** A picture whose header gives `width` x `height`, listed at `listed` px a side. */
    const crafted = (width: number, height: number, listed = PICTURE_SIDE) => {
      const shown = picture(1);
      const bytes = shown.file.bytes.slice();
      bytes.set(pngHead(width, height));
      const id = assetIdOf(bytes);
      const row: Asset = { ...shown.row, type: 'image/png', id, width: listed, height: listed };
      const [refused] = assetRefusals([row], new Map([[id, { type: 'image/png', bytes }]])).listed;
      return refused === undefined ? null : { reason: refused.reason, ...refused.params };
    };
    expect(crafted(PICTURE_SIDE, PICTURE_SIDE)).toBeNull();
    // Four times the cap a side, 64 MiB decoded, listed at the cap.
    const oversized = MAX_PICTURE_SIDE * 4;
    expect(crafted(oversized, oversized, MAX_PICTURE_SIDE)).toMatchObject({
      reason: 'assets.wrongSize',
      width: MAX_PICTURE_SIDE,
      foundWidth: oversized,
      foundHeight: oversized,
    });
    expect(crafted(PICTURE_SIDE, PICTURE_SIDE + 1)?.reason).toBe('assets.wrongSize');
    // A listing the schema would refuse is no way past the cap.
    expect(crafted(MAX_PICTURE_SIDE + 1, MAX_PICTURE_SIDE + 1, MAX_PICTURE_SIDE + 1)?.reason).toBe(
      'assets.wrongSize',
    );
  });

  it('refuses a picture that does not open with its header chunk', () => {
    const shown = picture(1);
    const bytes = shown.file.bytes.slice();
    // The signature stays; the first chunk is no longer named IHDR.
    bytes.set(new TextEncoder().encode('IDAT'), IHDR_TYPE_AT);
    const id = assetIdOf(bytes);
    const listed = meta({ assets: [{ ...shown.row, id }], picture: id });
    expect(refusalsOf(draft({ meta: listed, assets: { [id]: { type: 'image/png', bytes } } }))).toEqual([
      'assets.wrongSize @ meta assets.0',
    ]);
  });
});
