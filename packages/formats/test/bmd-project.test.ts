import { describe, expect, it } from 'vitest';
import {
  type Bmd,
  BmdProjectError,
  type BmdProjectErrorCode,
  BOB_TYPE_1BIT,
  BOB_TYPE_8BIT,
  BOB_TYPE_DOUBLE8BIT,
  BOB_TYPE_EMPTY,
  BOB_TYPE_TIMEMASK,
  bmdToProject,
  decodeBmd,
  decodeBobFrame,
  encodeBmd,
  greyPalette,
  normaliseProjectFiles,
  projectFilesToBmd,
  projectFromAtlasFrames,
} from '../src/bmd/index.js';
import { decodePcx } from '../src/pcx.js';
import { encodePng } from '../src/png.js';

/**
 * The `.bmd` project converter tests. All input is synthetic: a hand-packed `.bmd` holding every
 * bob type (empty, 8-bit, 1-bit mask, time mask with second bytes), then its PNG project and back.
 */

const LINE_EMPTY = 0xffffffff;
const lineControl = (xMin: number, offset: number): number => ((xMin << 22) | offset) >>> 0;

/** A synthetic `.bmd` with one bob of every type and hand-packed line streams. */
const sourceBmd = (): Bmd => {
  const packed = [
    // bob 1 (8-bit): row 0 writes indices 15, 20 at column 1; row 1 is empty; row 2 writes 40, 50.
    2, 15, 20, 0, 2, 40, 50, 0,
    // bob 2 (1-bit mask): row 0 writes 3 columns at column 1; row 1 skips 2 then writes 1 at column 2.
    3, 0, 0x82, 1, 0,
    // bob 3 (time mask): one row writes two pairs (index, time) at column 1.
    2, 8, 100, 9, 200, 0,
    // bob 4 (double byte): row 0 writes two pairs at column 0; row 1 writes one pair with second 0.
    2, 12, 180, 13, 200, 0, 1, 14, 0, 0,
  ];
  return {
    version: 1,
    firstBobId: 77,
    bobCount: 5,
    generatedNonEmptyLines: 7,
    generatedEmptyLines: 1,
    generatedPackedLines: 4,
    bobs: [
      { type: BOB_TYPE_EMPTY, area: { x: 0, y: 0, width: 0, height: 0 }, misc: 0 },
      { type: BOB_TYPE_8BIT, area: { x: 2, y: -3, width: 5, height: 3 }, misc: 0 },
      { type: BOB_TYPE_1BIT, area: { x: -1, y: 4, width: 4, height: 2 }, misc: 3 },
      { type: BOB_TYPE_TIMEMASK, area: { x: 0, y: 0, width: 3, height: 1 }, misc: 5 },
      { type: BOB_TYPE_DOUBLE8BIT, area: { x: -2, y: -2, width: 3, height: 2 }, misc: 6 },
    ],
    packedLineData: Uint8Array.from(packed),
    lineControl: Uint32Array.from([
      lineControl(1, 0),
      LINE_EMPTY,
      lineControl(0, 4),
      lineControl(1, 8),
      lineControl(0, 10),
      lineControl(1, 13),
      lineControl(0, 19),
      lineControl(2, 25),
    ]),
  };
};

const errorCode = async (promise: Promise<unknown>): Promise<BmdProjectErrorCode | undefined> => {
  try {
    await promise;
  } catch (err) {
    if (err instanceof BmdProjectError) return err.code;
    throw err;
  }
  return undefined;
};

describe('bmdToProject / projectFilesToBmd', () => {
  it('exports every bob type, skips PNGs for empty frames, and round-trips visual frames', async () => {
    const original = sourceBmd();
    const palette = greyPalette();
    const exported = await bmdToProject(encodeBmd(original), palette, 'cr_hum_body_00.bmd');

    expect(exported.header).toEqual({
      name: 'cr_hum_body_00',
      version: 1,
      firstBobId: 77,
      generatedNonEmptyLines: 7,
      generatedEmptyLines: 1,
      generatedPackedLines: 4,
    });
    expect(exported.frameCount).toBe(5);
    expect(exported.previews).toEqual([
      'frames/0001.png',
      'frames/0002.png',
      'frames/0003.png',
      'frames/0004.png',
    ]);
    expect(exported.files.has('frames/0000.png')).toBe(false);
    expect(exported.files.has('frames/0003.second.png')).toBe(true);
    expect(exported.files.has('frames/0004.second.png')).toBe(true);
    expect(exported.files.has('frames/0001.second.png')).toBe(false);
    expect(exported.files.has('metadata.csv')).toBe(true);
    expect(exported.files.has('palette.pcx')).toBe(true);
    expect(exported.files.has('README.txt')).toBe(true);

    const palettePcx = exported.files.get('palette.pcx');
    expect(palettePcx).toBeDefined();
    if (palettePcx !== undefined) {
      const decoded = decodePcx(palettePcx, 1000);
      expect(decoded.palette).toEqual(palette);
    }
    const metadata = new TextDecoder().decode(exported.files.get('metadata.csv'));
    expect(metadata).toContain('# name=cr_hum_body_00');
    expect(metadata).toContain('# version=1');
    expect(metadata).toContain('# firstBobId=77');
    expect(metadata).toContain('0,0,0,0,0,0,,');
    expect(metadata).toContain('3,3,0,0,3,1,frames/0003.png,frames/0003.second.png');
    expect(metadata).toContain('4,4,-2,-2,3,2,frames/0004.png,frames/0004.second.png');

    // A wrapped folder (as a folder picker or ZIP may deliver it) packs back to the same frames.
    const wrapped = normaliseProjectFiles(
      new Map([...exported.files].map(([path, bytes]) => [`cr_hum_body_00/${path}`, bytes])),
    );
    const repacked = await projectFilesToBmd(wrapped);
    expect(repacked.header).toEqual(exported.header);
    expect(repacked.frameCount).toBe(5);
    const bmd = decodeBmd(repacked.bytes);
    expect(bmd.bobs.map((bob) => ({ type: bob.type, area: bob.area }))).toEqual(
      original.bobs.map((bob) => ({ type: bob.type, area: bob.area })),
    );
    for (let index = 0; index < original.bobCount; index++) {
      const type = original.bobs[index]?.type;
      const mode = type === BOB_TYPE_DOUBLE8BIT ? 'alpha' : 'time';
      const before = decodeBobFrame(original, index, mode);
      const after = decodeBobFrame(bmd, index, mode);
      expect(after.width).toBe(before.width);
      expect(after.height).toBe(before.height);
      expect(after.mask).toEqual(before.mask);
      expect(after.pixels).toEqual(before.pixels);
      if (before.time !== undefined) expect(after.time).toEqual(before.time);
    }
  });

  it('maps an opaque colour that is not in the palette to the nearest palette colour', async () => {
    const palette = greyPalette();
    const rgba = Uint8Array.from([10, 10, 10, 255, 20, 20, 20, 255]);
    const files = new Map<string, Uint8Array>([
      [
        'metadata.csv',
        new TextEncoder().encode(
          '# bmd-project 1\n# name=probe\nindex,type,x,y,width,height,image,second\n0,1,0,0,2,1,frames/0000.png,\n',
        ),
      ],
      [
        'palette.pcx',
        (await bmdToProject(encodeBmd(sourceBmd()), palette, 'x')).files.get('palette.pcx') ??
          new Uint8Array(),
      ],
      ['frames/0000.png', await encodePng({ width: 2, height: 1, rgba })],
    ]);
    const packed = await projectFilesToBmd(files);
    const bmd = decodeBmd(packed.bytes);
    const frame = decodeBobFrame(bmd, 0, 'alpha');
    expect([...frame.mask]).toEqual([255, 255]);
    expect([...frame.pixels]).toEqual([10, 20]);
  });

  it('builds a project from atlas frames and packs it into 8-bit bobs', async () => {
    const exported = await projectFromAtlasFrames('atlas_example', greyPalette(), 12, [
      {
        offsetX: 0,
        offsetY: 0,
        width: 0,
        height: 0,
        indices: new Uint8Array(0),
        coverage: new Uint8Array(0),
      },
      {
        offsetX: 2,
        offsetY: -3,
        width: 2,
        height: 1,
        indices: Uint8Array.from([5, 9]),
        coverage: Uint8Array.from([255, 0]),
      },
    ]);
    expect(exported.header.name).toBe('atlas_example');
    expect(exported.header.firstBobId).toBe(12);
    expect(exported.frameCount).toBe(2);
    expect(exported.previews).toEqual(['frames/0001.png']);
    expect(exported.files.has('frames/0000.png')).toBe(false);
    const metadata = new TextDecoder().decode(exported.files.get('metadata.csv'));
    expect(metadata).toContain('# firstBobId=12');
    expect(metadata).toContain('0,0,0,0,0,0,,');
    expect(metadata).toContain('1,1,2,-3,2,1,frames/0001.png,');
    const packed = await projectFilesToBmd(exported.files);
    const bmd = decodeBmd(packed.bytes);
    expect(bmd.bobs.map((bob) => ({ type: bob.type, area: bob.area }))).toEqual([
      { type: BOB_TYPE_EMPTY, area: { x: 0, y: 0, width: 0, height: 0 } },
      { type: BOB_TYPE_8BIT, area: { x: 2, y: -3, width: 2, height: 1 } },
    ]);
    const frame = decodeBobFrame(bmd, 1, 'alpha');
    expect([...frame.mask]).toEqual([255, 0]);
    expect([...frame.pixels]).toEqual([5, 0]);
  });

  it('refuses a package without metadata, palette or matching frame size', async () => {
    const files = (
      await projectFromAtlasFrames('probe', greyPalette(), 0, [
        {
          offsetX: 0,
          offsetY: 0,
          width: 1,
          height: 1,
          indices: Uint8Array.from([15]),
          coverage: Uint8Array.from([255]),
        },
      ])
    ).files;
    const withoutMetadata = new Map(files);
    withoutMetadata.delete('metadata.csv');
    expect(await errorCode(projectFilesToBmd(withoutMetadata))).toBe('noMetadata');

    const withoutPalette = new Map(files);
    withoutPalette.delete('palette.pcx');
    expect(await errorCode(projectFilesToBmd(withoutPalette))).toBe('noPalette');

    const badSize = new Map(files);
    badSize.set(
      'frames/0000.png',
      await encodePng({ width: 2, height: 1, rgba: Uint8Array.from([0, 0, 0, 255, 0, 0, 0, 255]) }),
    );
    expect(await errorCode(projectFilesToBmd(badSize))).toBe('size');

    const missingFrame = new Map(files);
    missingFrame.delete('frames/0000.png');
    expect(await errorCode(projectFilesToBmd(missingFrame))).toBe('noImage');
  });

  it('refuses a .bmd it cannot decode and paths that climb out of the project', async () => {
    expect(await errorCode(bmdToProject(Uint8Array.from([1, 2, 3]), greyPalette(), 'bad'))).toBe('bmd');
    expect(await errorCode(projectFilesToBmd(new Map([['../metadata.csv', new Uint8Array(0)]])))).toBe(
      'metadata',
    );
  });
});
