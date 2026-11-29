import { PICTURE_LEGEND, planPicture } from '@open-northland/editor/terrain';
import { encodePcx } from '@open-northland/formats/pcx';
import { describe, expect, it } from 'vitest';
import { templatePcx } from '../../../../../src/entries/editor/first-screen/picture/draw.js';
import {
  MOST_PICTURE_BYTES,
  pngSides,
  readMapPicture,
  readPcxPicture,
} from '../../../../../src/entries/editor/first-screen/picture/read.js';

const SIDE = 60;
/** PCX header fields a test forges (the published PCX layout). */
const BITS_PER_PIXEL = 3;
const X_MAX = 8;
const Y_MAX = 10;
const PLANES = 65;
const BYTES_PER_LINE = 66;
const MEADOW_INDEX = 4;

const pcx = (width = SIDE, height = SIDE): Uint8Array =>
  encodePcx({ width, height, pixels: new Uint8Array(width * height).fill(MEADOW_INDEX) });
const forged = (write: (view: DataView, bytes: Uint8Array) => void): Uint8Array => {
  const bytes = pcx().slice();
  write(new DataView(bytes.buffer), bytes);
  return bytes;
};
const fileOf = (bytes: Uint8Array): Blob => new Blob([bytes.slice()]);

describe('reading a map picture', () => {
  it('reads an 8-bit PCX by its indexes, and the template it gives back as a field of meadow', async () => {
    expect(await readMapPicture(fileOf(pcx(SIDE + 1, SIDE)))).toMatchObject({
      kind: 'indexed',
      width: SIDE + 1,
      height: SIDE,
    });
    const template = await readMapPicture(fileOf(templatePcx(PICTURE_LEGEND, 'meadow green', SIDE)));
    if ('refused' in template) throw new Error(template.refused);
    expect(planPicture(template, PICTURE_LEGEND)).toMatchObject({ names: ['meadow green'], unrecognised: 0 });
  });

  it('refuses a forged or foreign file without throwing, before allocating its picture', async () => {
    expect(await readMapPicture(fileOf(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])))).toEqual({
      refused: 'format',
    });
    expect(await readMapPicture(fileOf(new Uint8Array(0)))).toEqual({ refused: 'format' });
    // A PCX mark alone, then a header with no area.
    expect(readPcxPicture(Uint8Array.from([0x0a, 5, 1, 8]))).toEqual({ refused: 'broken' });
    const flat = forged((view) => view.setUint16(X_MAX, 0xffff, true));
    expect(readPcxPicture(flat)).toEqual({ refused: 'side', width: 0x10000, height: SIDE });
    const huge = forged((view) => {
      view.setUint16(X_MAX, 1199, true);
      view.setUint16(Y_MAX, 799, true);
      view.setUint16(BYTES_PER_LINE, 1200, true);
    });
    expect(readPcxPicture(huge)).toEqual({ refused: 'side', width: 1200, height: 800 });
    const truecolour = forged((_, bytes) => {
      bytes[PLANES] = 3;
    });
    expect(readPcxPicture(truecolour)).toEqual({ refused: 'pcxColours' });
    const sixteen = forged((_, bytes) => {
      bytes[BITS_PER_PIXEL] = 4;
    });
    expect(readPcxPicture(sixteen)).toEqual({ refused: 'pcxColours' });
    const padded = forged((view) => view.setUint16(BYTES_PER_LINE, SIDE + 4, true));
    expect(readPcxPicture(padded)).toEqual({ refused: 'pcxLayout' });
    const unpacked = forged((_, bytes) => {
      bytes[2] = 0;
    });
    expect(readPcxPicture(unpacked)).toEqual({ refused: 'pcxLayout' });
  });

  it('reads a truncated PCX or one of empty runs to its end without hanging', () => {
    const cut = pcx().subarray(0, 200);
    expect(readPcxPicture(cut)).toMatchObject({ kind: 'indexed', width: SIDE, height: SIDE });
    // Runs of no pixel, all the way: every byte read moves on, so the decoder ends with the file.
    const empty = new Uint8Array(128 + 2 * 1024 * 1024).fill(0xc0);
    empty.set(pcx().subarray(0, 128));
    expect(readPcxPicture(empty)).toMatchObject({ kind: 'indexed', palette: undefined });
  });

  it('refuses a file larger than a map picture before reading it', async () => {
    const large = new Blob([new Uint8Array(MOST_PICTURE_BYTES + 1)]);
    expect(await readMapPicture(large)).toEqual({ refused: 'fileSize', bytes: MOST_PICTURE_BYTES + 1 });
  });

  it('reads the sides a PNG declares off its header alone, and refuses one of no map size before decoding', async () => {
    const header = Uint8Array.from([
      ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      ...[0, 0, 0, 13],
      ...[0x49, 0x48, 0x44, 0x52],
      ...[0, 0, 0x13, 0x88],
      ...[0, 0, 0, SIDE],
    ]);
    expect(pngSides(header)).toEqual({ width: 5000, height: SIDE });
    expect(await readMapPicture(fileOf(header))).toEqual({ refused: 'side', width: 5000, height: SIDE });
    const renamed = header.slice();
    renamed[12] = 0x58;
    expect(pngSides(renamed)).toBeNull();
    expect(await readMapPicture(fileOf(renamed))).toEqual({ refused: 'broken' });
    expect(pngSides(header.subarray(0, 20))).toBeNull();
  });
});
