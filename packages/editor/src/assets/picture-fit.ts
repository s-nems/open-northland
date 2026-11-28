import { ASSET_MAX_BYTES, MAX_PICTURE_SIDE } from '@open-northland/data/map-format';

/** A picture's sides in px. */
export interface PictureSides {
  readonly width: number;
  readonly height: number;
}

/** A picture as a map stores it: its PNG and its sides. */
export interface FittedPicture extends PictureSides {
  readonly png: Uint8Array;
}

/** While its PNG exceeds the cap, a picture's longer side steps down by a quarter (MAP-FORMAT.md
 *  "Picture conversion"). */
const STEP_DOWN = 3 / 4;

/** `source` scaled, aspect kept, so its longer side is at most `longest` px; never below 1 px. */
function scaledTo(source: PictureSides, longest: number): PictureSides {
  const scale = Math.min(1, longest / Math.max(source.width, source.height));
  return {
    width: Math.max(1, Math.round(source.width * scale)),
    height: Math.max(1, Math.round(source.height * scale)),
  };
}

/**
 * A picture of `source`'s sides written as the format stores it: scaled to 1024 px on the longer
 * side when it is longer, then, while the PNG `encode` writes exceeds 2 MiB, written again with the
 * longer side a quarter shorter. `encode` writes the picture at the sides it is given.
 */
export async function fitPicture(
  source: PictureSides,
  encode: (sides: PictureSides) => Promise<Uint8Array>,
): Promise<FittedPicture> {
  let sides = scaledTo(source, MAX_PICTURE_SIDE);
  for (;;) {
    const png = await encode(sides);
    const longest = Math.max(sides.width, sides.height);
    if (png.length <= ASSET_MAX_BYTES['image/png'] || longest === 1) return { png, ...sides };
    sides = scaledTo(sides, Math.floor(longest * STEP_DOWN));
  }
}
