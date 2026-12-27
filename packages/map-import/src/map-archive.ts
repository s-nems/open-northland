import { detectArchiveFormat } from './archives/entries.js';
import { unpackRar } from './archives/rar.js';
import { MAX_MAP_ZIP_BYTES, type MapZipRead, readMapEntries, readMapZip } from './map-zip.js';

/** The end-of-archive block a RAR closes with, its checksum included: of the 4.x format (technote
 *  `ENDARC_HEAD`) and of the 5.0 one (header type 5), on an archive that is no volume or the last. */
const RAR_END_BLOCKS: readonly (readonly number[])[] = [
  [0xc4, 0x3d, 0x7b, 0x00, 0x40, 0x07, 0x00],
  [0x1d, 0x77, 0x56, 0x51, 0x03, 0x05, 0x04, 0x00],
];

const closesAsRar = (bytes: Uint8Array): boolean =>
  RAR_END_BLOCKS.some((block) => block.every((byte, at) => bytes[bytes.length - block.length + at] === byte));

/**
 * The map of a zip ({@link readMapZip}), or of a RAR an author packed the same files into, read under
 * the same bounds and refusals. The RAR decoder checks each entry's checksum; a link, which its listing
 * does not tell from a file, is `damaged`. `unrarWasm` gives the `node-unrar-js` binary and is asked
 * only for a RAR; the read rejects when it does.
 */
export async function readMapArchive(
  bytes: Uint8Array,
  unrarWasm: () => Promise<ArrayBuffer>,
): Promise<MapZipRead> {
  if (bytes.length > MAX_MAP_ZIP_BYTES || detectArchiveFormat(bytes) !== 'rar') return readMapZip(bytes);
  const wasm = await unrarWasm();
  const read = await readMapEntries(bytes, (archive, builder, keep) =>
    unpackRar(archive, builder, keep, wasm),
  );
  // The decoder lists what is left of a cut archive as if it were whole.
  const taken = read.ok || read.refusal === 'noMap';
  return taken && !closesAsRar(bytes) ? { ok: false, refusal: 'damaged' } : read;
}
