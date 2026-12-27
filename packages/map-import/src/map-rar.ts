import { assetSuffix } from '@open-northland/map-format';
import { unpackRar } from './archives/rar.js';
import {
  MAX_MAP_ZIP_BYTES,
  type MapZipRead,
  type MapZipRefusal,
  pickedFolderZip,
  readMapEntries,
} from './map-zip.js';

/** The end-of-archive block a RAR closes with, its checksum included: of the 4.x format (technote
 *  `ENDARC_HEAD`) and of the 5.0 one (header type 5), on an archive that is not split into parts. */
const RAR_END_BLOCKS: readonly (readonly number[])[] = [
  [0xc4, 0x3d, 0x7b, 0x00, 0x40, 0x07, 0x00],
  [0x1d, 0x77, 0x56, 0x51, 0x03, 0x05, 0x04, 0x00],
];

const closesAsRar = (bytes: Uint8Array): boolean =>
  RAR_END_BLOCKS.some((block) => block.every((byte, at) => bytes[bytes.length - block.length + at] === byte));

/** The one map of a RAR as a zip `readMapZip` reads, or why it is not taken. */
export type MapRarZip =
  | { readonly ok: true; readonly zip: Uint8Array<ArrayBuffer> }
  | { readonly ok: false; readonly refusal: MapZipRefusal };

/**
 * The map an author packed into a RAR in place of the editor's zip, as a zip, read under the bounds and
 * refusals of `readMapZip`. The decoder checks each entry's checksum; a link, which its listing does not
 * tell from a file, is `damaged`. `unrarWasm` is the `node-unrar-js` binary. A header may claim a
 * dictionary of 2 GiB, which the decoder allocates and never gives back, so hostile bytes belong in a
 * worker that ends with the read.
 */
export async function mapRarZip(bytes: Uint8Array, unrarWasm: ArrayBuffer): Promise<MapRarZip> {
  if (bytes.length > MAX_MAP_ZIP_BYTES) return { ok: false, refusal: 'tooLarge' };
  const read = await readMapEntries(bytes, (rar, builder, keep) => unpackRar(rar, builder, keep, unrarWasm));
  // The decoder lists what is left of a cut archive as if it were whole.
  if ((read.ok || read.refusal === 'noMap') && !closesAsRar(bytes)) return { ok: false, refusal: 'damaged' };
  return read.ok ? { ok: true, zip: zipOf(read) } : read;
}

function zipOf({ mapId, texts, assets }: Extract<MapZipRead, { ok: true }>): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const files = new Map<string, Uint8Array>();
  for (const [suffix, text] of texts) files.set(`${mapId}${suffix}`, encoder.encode(text));
  for (const [id, { type, bytes }] of assets) files.set(`${mapId}${assetSuffix({ id, type })}`, bytes);
  return pickedFolderZip(files);
}
