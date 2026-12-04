import { crc32, deflateRawSync } from 'node:zlib';

/*
 * A minimal zip writer (PKWARE APPNOTE 6.3): one local header and deflated data per file, the central
 * directory, its end record. No zip64, so every size stays under 4 GiB, and no data descriptors. Entries
 * carry a fixed date, so the same files give the same bytes.
 */

export interface ZipEntry {
  /** A relative path with `/` separators. */
  readonly name: string;
  readonly bytes: Uint8Array;
}

const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_HEADER_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
const LOCAL_HEADER_BYTES = 30;
const CENTRAL_HEADER_BYTES = 46;
const END_BYTES = 22;
/** Version 2.0: deflate. */
const VERSION_NEEDED = 20;
/** Made on Unix (3, high byte) by spec 2.0, so the external attributes hold Unix permissions. */
const VERSION_MADE_BY = (3 << 8) | VERSION_NEEDED;
/** Bit 11: the name is UTF-8. */
const UTF8_NAME_FLAG = 1 << 11;
const DEFLATE_METHOD = 8;
/** 1980-01-01 00:00, the first date MS-DOS time holds: (year - 1980) << 9 | month << 5 | day. */
const DOS_DATE = (1 << 5) | 1;
const DOS_TIME = 0;
/** A regular file readable by everyone (`0o100644`), in the high half of the external attributes. */
const UNIX_FILE_ATTRIBUTES = 0o100644 * 0x10000;
const MAX_ENTRIES = 0xffff;
const MAX_SIZE = 0xffffffff;

export function zipArchive(entries: readonly ZipEntry[]): Uint8Array {
  if (entries.length > MAX_ENTRIES) throw new RangeError('too many zip entries');
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = deflateRawSync(entry.bytes);
    if (entry.bytes.length > MAX_SIZE || offset > MAX_SIZE) throw new RangeError('zip too large');
    const checksum = crc32(entry.bytes);
    const local = Buffer.alloc(LOCAL_HEADER_BYTES);
    local.writeUInt32LE(LOCAL_HEADER_SIGNATURE, 0);
    local.writeUInt16LE(VERSION_NEEDED, 4);
    local.writeUInt16LE(UTF8_NAME_FLAG, 6);
    local.writeUInt16LE(DEFLATE_METHOD, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(entry.bytes.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(CENTRAL_HEADER_BYTES);
    central.writeUInt32LE(CENTRAL_HEADER_SIGNATURE, 0);
    central.writeUInt16LE(VERSION_MADE_BY, 4);
    local.copy(central, 6, 4, 28);
    // Comment length, disk number and internal attributes stay 0.
    central.writeUInt32LE(UNIX_FILE_ATTRIBUTES, 38);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, data);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(END_BYTES);
  end.writeUInt32LE(END_SIGNATURE, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
