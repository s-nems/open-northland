import { type Asset, assetIdOf, assetTypeOf, isPictureAsset, MAX_PICTURE_SIDE } from '../assets.js';
import type { MapAssetFile } from '../files.js';
import { pictureSides } from '../picture.js';
import { type FindingDocument, Findings, type MapRefusal, refusal } from './findings.js';

const META: FindingDocument = { document: 'meta', subMap: null };

/**
 * Stage 9: every asset the meta document lists has its file, of the listed length and type, whose
 * bytes give the asset's id. A file's type is the one its name gives it, and its bytes must open as
 * a file of that type does; a picture's container gives the listed sides, neither past the format's
 * cap, so what a browser decodes is bounded by the listing (`pictureSides`). Unlisted files are
 * ignored.
 */
export function assetRefusals(
  assets: readonly Asset[],
  files: ReadonlyMap<string, MapAssetFile>,
): Findings<MapRefusal> {
  const refusals = new Findings<MapRefusal>();
  for (const [index, listed] of assets.entries()) {
    const path = ['assets', index];
    const asset = listed.id;
    const file = files.get(asset);
    if (file === undefined) {
      refusals.push(refusal('assets.missing', META, path, { asset }));
      continue;
    }
    // A file of another length is another file: its hash and type say nothing more.
    if (file.bytes.length !== listed.bytes) {
      const lengths = { asset, expected: listed.bytes, found: file.bytes.length };
      refusals.push(refusal('assets.wrongLength', META, path, lengths));
      continue;
    }
    const found = assetIdOf(file.bytes);
    if (found !== asset) refusals.push(refusal('assets.wrongHash', META, path, { asset, found }));
    // The name's type when that already differs, else the type the bytes open as, empty for neither.
    const type = file.type !== listed.type ? file.type : (assetTypeOf(file.bytes) ?? '');
    if (type !== listed.type) {
      refusals.push(refusal('assets.wrongType', META, path, { asset, expected: listed.type, found: type }));
      continue;
    }
    if (!isPictureAsset(listed)) continue;
    // A container that cannot be read gives no sides at all.
    const sides = pictureSides(listed.type, file.bytes) ?? { width: 0, height: 0 };
    const fits = Math.max(sides.width, sides.height) <= MAX_PICTURE_SIDE;
    if (!fits || sides.width !== listed.width || sides.height !== listed.height) {
      const size = { asset, width: listed.width, height: listed.height };
      refusals.push(
        refusal('assets.wrongSize', META, path, {
          ...size,
          foundWidth: sides.width,
          foundHeight: sides.height,
        }),
      );
    }
  }
  return refusals;
}
