import { assetIdOf, assetTypeOf } from '../assets.js';
import type { MapAssetFile, MapDocuments } from '../files.js';
import { type FindingDocument, Findings, type MapRefusal, refusal } from './findings.js';

const META: FindingDocument = { document: 'meta', subMap: null };

/**
 * Stage 9: every asset the meta document lists has its file, of the listed length and type, whose
 * bytes give the asset's id. A file's type is the one its name gives it, and its bytes must open as
 * a file of that type does. Unlisted files are ignored.
 */
export function assetRefusals(
  map: MapDocuments,
  files: ReadonlyMap<string, MapAssetFile>,
): Findings<MapRefusal> {
  const refusals = new Findings<MapRefusal>();
  for (const [index, listed] of map.meta.assets.entries()) {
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
    }
  }
  return refusals;
}
