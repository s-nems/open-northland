import { crc32, inflateRawSync } from 'node:zlib';

const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_HEADER_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
const END_BYTES = 22;
const CENTRAL_HEADER_BYTES = 46;
const LOCAL_HEADER_BYTES = 30;
const STORED_METHOD = 0;
const DEFLATE_METHOD = 8;
/** Bit 3: sizes and checksum follow the data instead of the local header. */
const DATA_DESCRIPTOR_FLAG = 1 << 3;

/**
 * The files of a zip by name, read through its central directory as an unzip tool does. It throws on
 * anything a strict reader refuses: an end record or central directory out of place, a local header
 * that disagrees with its central one, a directory entry, a data descriptor, an unknown method or a
 * checksum that does not match.
 */
export function unzip(archive: Uint8Array): ReadonlyMap<string, Buffer> {
  const zip = Buffer.from(archive);
  const end = zip.length - END_BYTES;
  if (zip.readUInt32LE(end) !== END_SIGNATURE) throw new Error('no end record at the end');
  const count = zip.readUInt16LE(end + 10);
  const directorySize = zip.readUInt32LE(end + 12);
  let at = zip.readUInt32LE(end + 16);
  if (at + directorySize !== end) throw new Error('the central directory does not end at the end record');
  const files = new Map<string, Buffer>();
  for (let index = 0; index < count; index += 1) {
    if (zip.readUInt32LE(at) !== CENTRAL_HEADER_SIGNATURE) throw new Error(`no central header at ${at}`);
    const flags = zip.readUInt16LE(at + 8);
    const method = zip.readUInt16LE(at + 10);
    const checksum = zip.readUInt32LE(at + 16);
    const packed = zip.readUInt32LE(at + 20);
    const size = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28);
    const extraLength = zip.readUInt16LE(at + 30);
    const commentLength = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + CENTRAL_HEADER_BYTES, at + CENTRAL_HEADER_BYTES + nameLength);
    if (name.endsWith('/')) throw new Error(`directory entry ${name}`);
    if ((flags & DATA_DESCRIPTOR_FLAG) !== 0) throw new Error(`${name} has a data descriptor`);
    if (zip.readUInt32LE(local) !== LOCAL_HEADER_SIGNATURE) throw new Error(`no local header for ${name}`);
    const localNameLength = zip.readUInt16LE(local + 26);
    const localName = zip.toString(
      'utf8',
      local + LOCAL_HEADER_BYTES,
      local + LOCAL_HEADER_BYTES + localNameLength,
    );
    // Version needed, flags, method, time, date, checksum and both sizes sit in the same order in both.
    const sameFields = zip.subarray(local + 4, local + 26).equals(zip.subarray(at + 6, at + 28));
    if (localName !== name || !sameFields) throw new Error(`the local header of ${name} disagrees`);
    const start = local + LOCAL_HEADER_BYTES + localNameLength + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + packed);
    if (method !== STORED_METHOD && method !== DEFLATE_METHOD) throw new Error(`${name}: method ${method}`);
    const bytes = method === DEFLATE_METHOD ? inflateRawSync(data) : Buffer.from(data);
    if (bytes.length !== size || crc32(bytes) !== checksum) throw new Error(`${name} does not check out`);
    files.set(name, bytes);
    at += CENTRAL_HEADER_BYTES + nameLength + extraLength + commentLength;
  }
  return files;
}
