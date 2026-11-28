import { ASSET_MAX_BYTES, MAX_PICTURE_SIDE, type PictureType } from '@open-northland/data/map-format';

/** A picture's sides in px. */
export interface PictureSides {
  readonly width: number;
  readonly height: number;
}

/** A picture written as one of the types a map stores, keeping every pixel or not. */
export interface PictureEncoding {
  readonly type: PictureType;
  readonly bytes: Uint8Array;
  readonly lossy: boolean;
}

/** A picture as a map stores it: its file and its sides. */
export interface FittedPicture extends PictureSides {
  readonly type: PictureType;
  readonly bytes: Uint8Array;
}

/** Writes a picture at the sides it is given in each way the browser can, its PNG first. */
export type PictureEncoder = (
  sides: PictureSides,
) => Promise<readonly [PictureEncoding, ...PictureEncoding[]]>;

/** A lossy file is stored only when it holds at most this share of the smallest lossless one, an
 *  editor design value: a photograph's lossy WebP is about a tenth of its lossless one, a drawing's
 *  nine tenths, which would blur its pixels for little (MAP-FORMAT.md "Picture conversion"). */
const LOSSY_SHARE = 1 / 2;

/** While the stored file exceeds the cap, a picture's longer side steps down by a quarter
 *  (MAP-FORMAT.md "Picture conversion"). */
const STEP_DOWN = 3 / 4;

/** `source` scaled, aspect kept, so its longer side is at most `longest` px; never below 1 px. */
function scaledTo(source: PictureSides, longest: number): PictureSides {
  const scale = Math.min(1, longest / Math.max(source.width, source.height));
  return {
    width: Math.max(1, Math.round(source.width * scale)),
    height: Math.max(1, Math.round(source.height * scale)),
  };
}

/** The file a picture is stored as: the smallest lossless one, the first of equal ones, unless a
 *  lossy one is smaller by far. */
function chosen([png, ...others]: readonly [PictureEncoding, ...PictureEncoding[]]): PictureEncoding {
  let lossless = png;
  let lossy: PictureEncoding | null = null;
  for (const each of others) {
    if (!each.lossy) lossless = each.bytes.length < lossless.bytes.length ? each : lossless;
    else if (lossy === null || each.bytes.length < lossy.bytes.length) lossy = each;
  }
  return lossy !== null && lossy.bytes.length <= lossless.bytes.length * LOSSY_SHARE ? lossy : lossless;
}

/**
 * A picture of `source`'s sides written as the format stores it: scaled to 1024 px on the longer
 * side when it is longer, as the file `chosen` takes of those `encode` writes, so never larger than
 * its PNG; while that exceeds 2 MiB, written again with the longer side a quarter shorter.
 */
export async function fitPicture(source: PictureSides, encode: PictureEncoder): Promise<FittedPicture> {
  let sides = scaledTo(source, MAX_PICTURE_SIDE);
  for (;;) {
    const { type, bytes } = chosen(await encode(sides));
    const longest = Math.max(sides.width, sides.height);
    if (bytes.length <= ASSET_MAX_BYTES[type] || longest === 1) return { type, bytes, ...sides };
    sides = scaledTo(sides, Math.floor(longest * STEP_DOWN));
  }
}
