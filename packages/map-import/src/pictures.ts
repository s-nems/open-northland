import type { HypertextPicture } from '@open-northland/data';
import { type Asset, assetIdOf, convertedPictureFile } from '@open-northland/data/map-format';
import {
  type HypertextBudget,
  type IncludeResolver,
  type PictureResolver,
  renderHypertext,
} from '@open-northland/formats/hypertext';
import { assertPaletteBytes, paletteToRgba } from '@open-northland/formats/image';
import { DecodeLimitError } from '@open-northland/formats/limit';
import { decodePcx } from '@open-northland/formats/pcx';
import { encodePng } from '@open-northland/formats/png';
import { errorMessage } from './errors.js';

/** Observation over the corpus: a page picture surrounds its subject with palette index 0, whose
 *  entry is the key colour (magenta or blue), so that index draws as nothing. */
const COLOR_KEY_INDEX = 0;
const OPAQUE = 0xff;

/** A picture converted to PNG, and its size in px. */
export interface EncodedPicture {
  readonly png: Uint8Array;
  readonly width: number;
  readonly height: number;
}

/** A converted picture as a map lists it among its assets. */
export function pictureAsset(picture: EncodedPicture): Asset {
  const { png, width, height } = picture;
  return { id: assetIdOf(png), type: 'image/png', bytes: png.length, width, height };
}

/** The pictures hypertext pages name: each PNG by emitted file name, and the resolver a render uses. */
export interface PagePictures {
  readonly picture: PictureResolver;
  readonly files: ReadonlyMap<string, EncodedPicture>;
}

/**
 * Converts every picture `pages` name and returns the resolver a second render looks them up through;
 * the first render collects the names through the same includes. `read` finds a picture by its
 * lower-cased file name. A picture is named by its asset id, so equal bytes converge on one file
 * whichever folder and language ship them. An absent or undecodable picture warns and is left out,
 * so its page renders without it; one over `maxPixels` throws the decoder's `DecodeLimitError`.
 */
export async function collectPagePictures(
  read: (name: string) => Promise<Uint8Array | undefined> | Uint8Array | undefined,
  pages: Iterable<string>,
  include: IncludeResolver,
  warn: (message: string) => void,
  maxPixels = Number.POSITIVE_INFINITY,
  budget?: HypertextBudget,
): Promise<PagePictures> {
  const wanted = new Set<string>();
  const collect: PictureResolver = (name) => {
    wanted.add(name);
    return undefined;
  };
  for (const page of pages)
    renderHypertext(page, { include, picture: collect, ...(budget === undefined ? {} : { budget }) });
  const pictures = new Map<string, HypertextPicture>();
  const files = new Map<string, EncodedPicture>();
  for (const name of wanted) {
    try {
      const bytes = await read(name);
      if (bytes === undefined) {
        warn(`picture ${name} not found`);
        continue;
      }
      const converted = await convertPicture(bytes, maxPixels);
      const file = convertedPictureFile({ id: assetIdOf(converted.png), type: 'image/png' });
      pictures.set(name, { kind: 'picture', file, width: converted.width, height: converted.height });
      files.set(file, converted);
    } catch (err) {
      if (err instanceof DecodeLimitError) throw err;
      warn(`picture ${name} undecodable: ${errorMessage(err)}`);
    }
  }
  return { picture: (name) => pictures.get(name), files };
}

async function convertPicture(bytes: Uint8Array, maxPixels: number): Promise<EncodedPicture> {
  const { width, height, pixels, palette } = decodePcx(bytes, maxPixels);
  if (palette === undefined) throw new Error('picture has no palette');
  assertPaletteBytes(palette, 'hypertext picture');
  const rgba = paletteToRgba(pixels, palette, (i) => (pixels[i] === COLOR_KEY_INDEX ? 0 : OPAQUE));
  return { png: await encodePng({ width, height, rgba }), width, height };
}
