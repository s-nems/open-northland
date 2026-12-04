import { inflateRawSync } from 'node:zlib';

const CENTRAL_HEADER_SIGNATURE = 0x02014b50;
const END_BYTES = 22;
const CENTRAL_HEADER_BYTES = 46;
const LOCAL_HEADER_BYTES = 30;
const DEFLATE_METHOD = 8;

/** The files of a zip by name, read through its central directory as an unzip tool does. */
export function unzip(archive: Uint8Array): ReadonlyMap<string, Buffer> {
  const zip = Buffer.from(archive);
  const end = zip.length - END_BYTES;
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const files = new Map<string, Buffer>();
  for (let index = 0; index < count; index += 1) {
    if (zip.readUInt32LE(at) !== CENTRAL_HEADER_SIGNATURE) throw new Error(`no central header at ${at}`);
    const method = zip.readUInt16LE(at + 10);
    const packed = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const extraLength = zip.readUInt16LE(at + 30);
    const commentLength = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + CENTRAL_HEADER_BYTES, at + CENTRAL_HEADER_BYTES + nameLength);
    const start = local + LOCAL_HEADER_BYTES + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + packed);
    files.set(name, method === DEFLATE_METHOD ? inflateRawSync(data) : Buffer.from(data));
    at += CENTRAL_HEADER_BYTES + nameLength + extraLength + commentLength;
  }
  return files;
}
