import { PICTURE_LEGEND, planPicture } from '@open-northland/editor/terrain';
import { encodePcx } from '@open-northland/formats/pcx';
import { describe, expect, it } from 'vitest';
import { templatePcx } from '../../../../../src/entries/editor/first-screen/picture/draw.js';
import {
  MOST_PICTURE_BYTES,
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
const HEADER_BYTES = 128;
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

  it('reads an odd width in rows of the width alone, as some writers store it', () => {
    const width = SIDE + 1;
    const header = forged((view) => {
      view.setUint16(X_MAX, width - 1, true);
      view.setUint16(BYTES_PER_LINE, width, true);
    }).subarray(0, HEADER_BYTES);
    // Each row of its own index, as literals of one byte each: a row read one byte longer shifts them.
    const rows = Array.from({ length: SIDE }, (_, row) => new Uint8Array(width).fill(row % 2 === 0 ? 3 : 4));
    const read = readPcxPicture(Uint8Array.from([...header, ...rows.flatMap((row) => [...row])]));
    if ('refused' in read || read.kind !== 'indexed') throw new Error('not read');
    expect([read.pixels[0], read.pixels[width - 1], read.pixels[width], read.pixels.at(-1)]).toEqual([
      3, 3, 4, 4,
    ]);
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

  it('refuses a PCX whose pixels end before its last row, and reads a file of empty runs to its end', () => {
    expect(readPcxPicture(pcx().subarray(0, 200))).toEqual({ refused: 'broken' });
    // Runs of no pixel, all the way: every byte read moves on, so the decoder ends with the file.
    const empty = new Uint8Array(HEADER_BYTES + 2 * 1024 * 1024).fill(0xc0);
    empty.set(pcx().subarray(0, HEADER_BYTES));
    expect(readPcxPicture(empty)).toEqual({ refused: 'broken' });
  });

  it('refuses a file larger than a map picture before reading it', async () => {
    const large = new Blob([new Uint8Array(MOST_PICTURE_BYTES + 1)]);
    expect(await readMapPicture(large)).toEqual({ refused: 'fileSize', bytes: MOST_PICTURE_BYTES + 1 });
  });

  it('refuses a PNG of a side no map has off its header alone, before decoding it', async () => {
    const header = Uint8Array.from([
      ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      ...[0, 0, 0, 13],
      ...[0x49, 0x48, 0x44, 0x52],
      ...[0, 0, 0x13, 0x88],
      ...[0, 0, 0, SIDE],
    ]);
    expect(await readMapPicture(fileOf(header))).toEqual({ refused: 'side', width: 5000, height: SIDE });
  });
});
