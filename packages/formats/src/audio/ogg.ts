/**
 * Ogg page framing (RFC 3533): packets laced into 255-byte segments, at most 255 segments a page,
 * each page carrying its stream serial, sequence number, granule position and CRC.
 */

export interface OggPacket {
  readonly data: Uint8Array;
  /** The codec's position after this packet; a page takes the granule of its last finished packet. */
  readonly granule: number;
  /** Ends the page after this packet, as a codec's header packets need. */
  readonly flush?: boolean;
}

const CAPTURE = [0x4f, 0x67, 0x67, 0x53]; // "OggS"
const HEADER_BYTES = 27;
const MAX_SEGMENTS = 255;
const SEGMENT_BYTES = 255;
const FLAG_CONTINUED = 0x01;
const FLAG_FIRST = 0x02;
const FLAG_LAST = 0x04;
/** A page on which no packet finishes. */
const NO_GRANULE = -1;
const GRANULE_OFFSET = 6;
const SERIAL_OFFSET = 14;
const SEQUENCE_OFFSET = 18;
const CRC_OFFSET = 22;
const SEGMENT_COUNT_OFFSET = 26;

interface Segment {
  readonly bytes: Uint8Array;
  /** Set on a packet's final segment. */
  readonly packet: OggPacket | null;
}

/** One logical stream holding `packets` in order, its first page marked first and its last last. */
export function oggStream(serial: number, packets: readonly OggPacket[]): Uint8Array {
  const pages: Uint8Array[] = [];
  let pending: Segment[] = [];
  let continued = false;
  const flush = (last: boolean): void => {
    const finished = pending.filter((s) => s.packet !== null);
    const granule = finished.at(-1)?.packet?.granule ?? NO_GRANULE;
    const flags =
      (continued ? FLAG_CONTINUED : 0) | (pages.length === 0 ? FLAG_FIRST : 0) | (last ? FLAG_LAST : 0);
    pages.push(page(serial, pages.length, flags, granule, pending));
    continued = pending.at(-1)?.packet === null;
    pending = [];
  };
  for (const [index, packet] of packets.entries()) {
    // A packet of an exact multiple of 255 bytes ends with an empty segment.
    for (let at = 0; ; at += SEGMENT_BYTES) {
      const end = Math.min(at + SEGMENT_BYTES, packet.data.length);
      const finalSegment = end - at < SEGMENT_BYTES;
      pending.push({ bytes: packet.data.subarray(at, end), packet: finalSegment ? packet : null });
      if (pending.length === MAX_SEGMENTS && !(finalSegment && index === packets.length - 1)) flush(false);
      if (finalSegment) break;
    }
    if (index === packets.length - 1) flush(true);
    else if (packet.flush === true && pending.length > 0) flush(false);
  }
  const out = new Uint8Array(pages.reduce((sum, p) => sum + p.length, 0));
  let offset = 0;
  for (const p of pages) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function page(
  serial: number,
  sequence: number,
  flags: number,
  granule: number,
  segments: Segment[],
): Uint8Array {
  const body = segments.reduce((sum, s) => sum + s.bytes.length, 0);
  const out = new Uint8Array(HEADER_BYTES + segments.length + body);
  const view = new DataView(out.buffer);
  out.set(CAPTURE);
  out[VERSION_OFFSET] = STREAM_VERSION;
  out[FLAGS_OFFSET] = flags;
  view.setBigInt64(GRANULE_OFFSET, BigInt(granule), true);
  view.setUint32(SERIAL_OFFSET, serial, true);
  view.setUint32(SEQUENCE_OFFSET, sequence, true);
  out[SEGMENT_COUNT_OFFSET] = segments.length;
  let at = HEADER_BYTES;
  for (const s of segments) out[at++] = s.bytes.length;
  for (const s of segments) {
    out.set(s.bytes, at);
    at += s.bytes.length;
  }
  view.setUint32(CRC_OFFSET, oggCrc(out), true);
  return out;
}

const CRC_POLY = 0x04c11db7;
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let byte = 0; byte < 256; byte++) {
    let crc = byte << 24;
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x80000000 ? (crc << 1) ^ CRC_POLY : crc << 1;
    table[byte] = crc >>> 0;
  }
  return table;
})();

/** Ogg's page CRC-32: polynomial 0x04c11db7, most significant bit first, initial value and final XOR
 *  zero, over the page with its CRC field zeroed. */
export function oggCrc(bytes: Uint8Array): number {
  return crcOver(0, bytes);
}

function crcOver(start: number, bytes: Uint8Array): number {
  let crc = start;
  for (const byte of bytes) crc = ((crc << 8) ^ (CRC_TABLE[(crc >>> 24) ^ byte] ?? 0)) >>> 0;
  return crc;
}

const CRC_BYTES = 4;
const STREAM_VERSION = 0;
const VERSION_OFFSET = 4;
const FLAGS_OFFSET = 5;

/** One page as a reader sees it: whether it continues a packet of the page before, its lacing values
 *  (a value under 255 ends a packet), the body they divide and its granule position. */
interface OggPageView {
  readonly continued: boolean;
  readonly lacing: Uint8Array;
  readonly body: Uint8Array;
  readonly granule: bigint;
}

/** Whether the first packet of the first page of `bytes` opens with the ASCII text `magic`, read from
 *  the page header alone. */
export function opensWithPacket(bytes: Uint8Array, magic: string): boolean {
  const body = HEADER_BYTES + (bytes[SEGMENT_COUNT_OFFSET] ?? 0);
  return CAPTURE.every((byte, i) => bytes[i] === byte) && asciiAt(bytes, body, magic);
}

/** Whether `bytes` holds the ASCII text `text` at `at`. */
export function asciiAt(bytes: ArrayLike<number>, at: number, text: string): boolean {
  return [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0));
}

/**
 * Hands each packet of `bytes` to `visit` in order, as its first `headBytes` bytes and its length,
 * and answers whether `bytes` is nothing but whole pages of one logical stream, each of version 0
 * with its checksum right, every packet that continues on a page marked so and none left open at
 * the end. It stops at the first page that is not, or when `visit` answers false. A decoder skips
 * what a reader so strict refuses, so a file it accepts holds no packet the reader did not see.
 */
export function readOggPackets(
  bytes: Uint8Array,
  headBytes: number,
  visit: (head: readonly number[], length: number) => boolean,
): boolean {
  let head: number[] = [];
  let length = 0;
  let open = false;
  const read = readOggPages(bytes, ({ continued, lacing, body }) => {
    if (continued !== open) return false;
    let at = 0;
    for (const segment of lacing) {
      for (let i = 0; i < segment && head.length < headBytes; i++) head.push(body[at + i] ?? 0);
      at += segment;
      length += segment;
      open = segment === SEGMENT_BYTES;
      if (open) continue;
      if (!visit(head, length)) return false;
      head = [];
      length = 0;
    }
    return true;
  });
  return read && !open;
}

/** The whole packets of one logical stream and the granule position of its last page. */
export interface OggStreamPackets {
  readonly packets: readonly Uint8Array[];
  readonly endGranule: bigint;
}

/** Every packet of `bytes` whole, or null where `readOggPackets` would refuse the stream. A packet
 *  inside one page is a view of `bytes`; one that crosses pages is copied together. */
export function readOggStream(bytes: Uint8Array): OggStreamPackets | null {
  const packets: Uint8Array[] = [];
  let parts: Uint8Array[] = [];
  let endGranule = BigInt(NO_GRANULE);
  const read = readOggPages(bytes, ({ continued, lacing, body, granule }) => {
    if (continued !== parts.length > 0) return false;
    endGranule = granule;
    let at = 0;
    for (const segment of lacing) {
      parts.push(body.subarray(at, at + segment));
      at += segment;
      if (segment === SEGMENT_BYTES) continue;
      packets.push(parts.length === 1 ? (parts[0] ?? new Uint8Array()) : joined(parts));
      parts = [];
    }
    return true;
  });
  return read && parts.length === 0 ? { packets, endGranule } : null;
}

function joined(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Hands each page of `bytes` to `visit`, as `readOggPackets` reads them. */
function readOggPages(bytes: Uint8Array, visit: (page: OggPageView) => boolean): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let serial: number | null = null;
  let at = 0;
  while (at < bytes.length) {
    if (at + HEADER_BYTES > bytes.length || !CAPTURE.every((byte, i) => bytes[at + i] === byte)) return false;
    if (bytes[at + VERSION_OFFSET] !== STREAM_VERSION) return false;
    const pageSerial = view.getUint32(at + SERIAL_OFFSET, true);
    if (serial !== null && pageSerial !== serial) return false;
    serial = pageSerial;
    const segments = bytes[at + SEGMENT_COUNT_OFFSET] ?? 0;
    const bodyAt = at + HEADER_BYTES + segments;
    if (bodyAt > bytes.length) return false;
    const lacing = bytes.subarray(at + HEADER_BYTES, bodyAt);
    const end = bodyAt + lacing.reduce((sum, length) => sum + length, 0);
    if (end > bytes.length) return false;
    let crc = crcOver(0, bytes.subarray(at, at + CRC_OFFSET));
    crc = crcOver(crc, new Uint8Array(CRC_BYTES));
    crc = crcOver(crc, bytes.subarray(at + CRC_OFFSET + CRC_BYTES, end));
    if (crc !== view.getUint32(at + CRC_OFFSET, true)) return false;
    const continued = ((bytes[at + FLAGS_OFFSET] ?? 0) & FLAG_CONTINUED) !== 0;
    const granule = view.getBigInt64(at + GRANULE_OFFSET, true);
    if (!visit({ continued, lacing, body: bytes.subarray(bodyAt, end), granule })) return false;
    at = end;
  }
  return serial !== null;
}
