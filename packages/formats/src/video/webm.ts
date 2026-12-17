/**
 * A WebM film's header facts, read from its EBML element headers (RFC 8794) and Matroska elements
 * (RFC 9559) as the WebM subset narrows them, never by decoding its media. It accepts one shape only:
 * a known-size Segment ending at the end of the file, one VP9 profile 0 picture track without alpha,
 * stereo 3D or content encodings, at most one Opus sound track at 48 kHz in mono or stereo, Cues, and
 * a declared duration that reaches the last cluster. Every read is bounded by its parent element, and
 * each step moves past at least one element header, so hostile bytes end in a refusal.
 */

/** A film the reader accepts: its picture's sides in px, its declared length, whether it has sound. */
export interface WebmFilm {
  readonly kind: 'film';
  readonly width: number;
  readonly height: number;
  readonly seconds: number;
  readonly sound: boolean;
}

/**
 * Why bytes are not a film the reader accepts: not WebM; an element that overruns its parent or a
 * malformed number; a file that does not end where its Segment does (cut short, bytes after it, or
 * an unknown size); a top-level element a film does not hold (chapters, attachments); a track set
 * other than one picture and at most one sound, or a block of an undeclared track; a picture or
 * sound track of another codec or shape; a duration missing or short of the last cluster; no Cues;
 * no picture frame.
 */
export type WebmRefusal =
  | 'notWebm'
  | 'damaged'
  | 'cut'
  | 'extra'
  | 'tracks'
  | 'video'
  | 'sound'
  | 'duration'
  | 'cues'
  | 'empty';

export type WebmReading = WebmFilm | { readonly kind: 'refused'; readonly reason: WebmRefusal };

/** Element ids with their length marker kept (RFC 8794 section 5; RFC 9559 section 5.1). */
const ID = {
  ebml: 0x1a45dfa3,
  ebmlReadVersion: 0x42f7,
  docType: 0x4282,
  docTypeReadVersion: 0x4285,
  segment: 0x18538067,
  seekHead: 0x114d9b74,
  info: 0x1549a966,
  timestampScale: 0x2ad7b1,
  duration: 0x4489,
  tracks: 0x1654ae6b,
  trackEntry: 0xae,
  trackNumber: 0xd7,
  trackType: 0x83,
  codecId: 0x86,
  codecPrivate: 0x63a2,
  contentEncodings: 0x6d80,
  video: 0xe0,
  pixelWidth: 0xb0,
  pixelHeight: 0xba,
  displayWidth: 0x54b0,
  displayHeight: 0x54ba,
  displayUnit: 0x54b2,
  stereoMode: 0x53b8,
  alphaMode: 0x53c0,
  colour: 0x55b0,
  bitsPerChannel: 0x55b2,
  audio: 0xe1,
  samplingFrequency: 0xb5,
  channels: 0x9f,
  cues: 0x1c53bb6b,
  cuePoint: 0xbb,
  cluster: 0x1f43b675,
  timestamp: 0xe7,
  simpleBlock: 0xa3,
  blockGroup: 0xa0,
  block: 0xa1,
  blockAdditions: 0x75a1,
  tags: 0x1254c367,
  void: 0xec,
  crc32: 0xbf,
} as const;

/** The Segment's children a film may hold; any other, such as chapters or attachments, refuses it. */
const SEGMENT_CHILDREN: ReadonlySet<number> = new Set([
  ID.seekHead,
  ID.info,
  ID.tracks,
  ID.cues,
  ID.cluster,
  ID.tags,
  ID.void,
  ID.crc32,
]);

const TRACK_TYPE_VIDEO = 1;
const TRACK_TYPE_AUDIO = 2;
const VP9 = 'V_VP9';
const OPUS = 'A_OPUS';
const OPUS_RATE = 48_000;
const MAX_SOUND_CHANNELS = 2;
/** RFC 9559: Info's TimestampScale defaults to 1 ms in nanoseconds; Audio's SamplingFrequency to
 *  8 kHz and Channels to 1. */
const DEFAULT_TIMESTAMP_SCALE = 1_000_000;
const DEFAULT_SAMPLING_FREQUENCY = 8000;
const DEFAULT_CHANNELS = 1;
const NANOSECONDS_PER_SECOND = 1e9;
/** EBMLReadVersion 1 is the only one; WebM writers declare DocTypeReadVersion 2 at most. */
const EBML_READ_VERSION = 1;
const MAX_DOC_TYPE_READ_VERSION = 2;
/** An element id is at most 4 bytes, a size at most 8 (RFC 8794 sections 5 and 6). */
const MAX_ID_BYTES = 4;
const MAX_SIZE_BYTES = 8;
/** The longest string field read: a DocType or CodecID is a few ASCII letters. */
const MAX_STRING_BYTES = 64;
/** A block's header after its track number: a 16-bit relative timestamp, then a flags byte whose bits
 *  1-2 are the lacing (RFC 9559 section 10.1). */
const BLOCK_TIMESTAMP_BYTES = 2;
const BLOCK_LACING_BITS = 0x06;
/** A VP9 frame opens with the frame marker `10` and the profile's low and high bits (VP9 bitstream
 *  specification, section 6.2): profile 0, always 8-bit 4:2:0, has both clear. */
const VP9_MARKER_AND_PROFILE_MASK = 0xf0;
const VP9_MARKER_PROFILE_0 = 0x80;
/** WebM's VP9 CodecPrivate is a list of ID, length, value features; 1 is the profile, 3 the bit depth
 *  (WebM codec mapping for VP9). */
const VP9_FEATURE_PROFILE = 1;
const VP9_FEATURE_BIT_DEPTH = 3;
const VP9_BIT_DEPTH = 8;
const DISPLAY_UNIT_PIXELS = 0;

class Refused extends Error {
  constructor(readonly reason: WebmRefusal) {
    super(reason);
  }
}

interface Element {
  readonly id: number;
  readonly start: number;
  readonly end: number;
}

interface Span {
  readonly start: number;
  readonly end: number;
}

/** An EBML variable-size integer at `at`: its value and length. An id keeps its length marker; a size
 *  of all one bits is unknown, `null`. */
function vint(
  bytes: Uint8Array,
  at: number,
  limit: number,
  keepMarker: boolean,
): { value: number | null; length: number } {
  const first = bytes[at];
  if (first === undefined || at >= limit || first === 0) throw new Refused('damaged');
  const length = Math.clz32(first) - 23;
  if (at + length > limit) throw new Refused('damaged');
  const mask = 0xff >> length;
  let value = keepMarker ? first : first & mask;
  let allOnes = (first & mask) === mask;
  for (let i = 1; i < length; i++) {
    const byte = bytes[at + i] ?? 0;
    value = value * 256 + byte;
    allOnes &&= byte === 0xff;
  }
  if (!keepMarker && allOnes) return { value: null, length };
  if (value > Number.MAX_SAFE_INTEGER) throw new Refused('damaged');
  return { value, length };
}

/** The element whose header starts at `at`, refused when it runs past `limit`. */
function element(bytes: Uint8Array, at: number, limit: number): Element {
  const id = vint(bytes, at, limit, true);
  if (id.length > MAX_ID_BYTES || id.value === null) throw new Refused('damaged');
  const size = vint(bytes, at + id.length, limit, false);
  if (size.length > MAX_SIZE_BYTES || size.value === null) throw new Refused('damaged');
  const start = at + id.length + size.length;
  const end = start + size.value;
  if (end > limit) throw new Refused('damaged');
  return { id: id.value, start, end };
}

function* children(bytes: Uint8Array, parent: Span): Generator<Element> {
  for (let at = parent.start; at < parent.end; ) {
    const child = element(bytes, at, parent.end);
    yield child;
    at = child.end;
  }
}

function uint(bytes: Uint8Array, { start, end }: Span): number {
  if (end - start > MAX_SIZE_BYTES) throw new Refused('damaged');
  let value = 0;
  for (let at = start; at < end; at++) value = value * 256 + (bytes[at] ?? 0);
  if (value > Number.MAX_SAFE_INTEGER) throw new Refused('damaged');
  return value;
}

function float(bytes: Uint8Array, { start, end }: Span): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset + start, end - start);
  if (end - start === 0) return 0;
  if (end - start === 4) return view.getFloat32(0);
  if (end - start === 8) return view.getFloat64(0);
  throw new Refused('damaged');
}

/** An ASCII string field, its trailing zero padding dropped. */
function ascii(bytes: Uint8Array, { start, end }: Span): string {
  if (end - start > MAX_STRING_BYTES) throw new Refused('damaged');
  return String.fromCharCode(...bytes.subarray(start, end)).replace(/\0+$/, '');
}

interface Track {
  readonly number: number;
  readonly type: 'video' | 'audio';
}

/** The EBML header's checks: a WebM document of a read version this reader knows. */
function readHeader(bytes: Uint8Array): Element {
  let header: Element;
  try {
    header = element(bytes, 0, bytes.length);
  } catch {
    throw new Refused('notWebm');
  }
  if (header.id !== ID.ebml) throw new Refused('notWebm');
  let docType = '';
  let readVersion = EBML_READ_VERSION;
  let docTypeReadVersion = 1;
  for (const field of children(bytes, header)) {
    if (field.id === ID.docType) docType = ascii(bytes, field);
    else if (field.id === ID.ebmlReadVersion) readVersion = uint(bytes, field);
    else if (field.id === ID.docTypeReadVersion) docTypeReadVersion = uint(bytes, field);
  }
  if (docType !== 'webm' || readVersion !== EBML_READ_VERSION) throw new Refused('notWebm');
  if (docTypeReadVersion > MAX_DOC_TYPE_READ_VERSION) throw new Refused('notWebm');
  return header;
}

/** Whether a VP9 track's CodecPrivate, when present, names profile 0 at 8 bits. */
function vp9FeaturesFit(bytes: Uint8Array, { start, end }: Span): boolean {
  for (let at = start; at + 2 <= end; ) {
    const id = bytes[at] ?? 0;
    const length = bytes[at + 1] ?? 0;
    const value = { start: at + 2, end: at + 2 + length };
    if (value.end > end) return false;
    if (id === VP9_FEATURE_PROFILE && uint(bytes, value) !== 0) return false;
    if (id === VP9_FEATURE_BIT_DEPTH && uint(bytes, value) !== VP9_BIT_DEPTH) return false;
    at = value.end;
  }
  return true;
}

/** A VP9 picture's sides, refused for any shape a stored film does not take. */
function readVideo(bytes: Uint8Array, video: Element): { width: number; height: number } {
  let width = 0;
  let height = 0;
  let displayWidth: number | null = null;
  let displayHeight: number | null = null;
  let displayUnit = DISPLAY_UNIT_PIXELS;
  for (const field of children(bytes, video)) {
    if (field.id === ID.pixelWidth) width = uint(bytes, field);
    else if (field.id === ID.pixelHeight) height = uint(bytes, field);
    else if (field.id === ID.displayWidth) displayWidth = uint(bytes, field);
    else if (field.id === ID.displayHeight) displayHeight = uint(bytes, field);
    else if (field.id === ID.displayUnit) displayUnit = uint(bytes, field);
    else if (field.id === ID.stereoMode || field.id === ID.alphaMode) {
      if (uint(bytes, field) !== 0) throw new Refused('video');
    } else if (field.id === ID.colour) {
      for (const colour of children(bytes, field)) {
        if (colour.id !== ID.bitsPerChannel) continue;
        const bits = uint(bytes, colour);
        if (bits !== 0 && bits !== VP9_BIT_DEPTH) throw new Refused('video');
      }
    }
  }
  if (width < 1 || height < 1) throw new Refused('video');
  // Pixels shown at another aspect than they are stored in are not square.
  const squarePixels =
    displayUnit === DISPLAY_UNIT_PIXELS &&
    (displayWidth === null || displayWidth === width) &&
    (displayHeight === null || displayHeight === height);
  if (!squarePixels) throw new Refused('video');
  return { width, height };
}

function readAudio(bytes: Uint8Array, audio: Element): void {
  let rate = DEFAULT_SAMPLING_FREQUENCY;
  let channels = DEFAULT_CHANNELS;
  for (const field of children(bytes, audio)) {
    if (field.id === ID.samplingFrequency) rate = float(bytes, field);
    else if (field.id === ID.channels) channels = uint(bytes, field);
  }
  if (rate !== OPUS_RATE || channels < 1 || channels > MAX_SOUND_CHANNELS) throw new Refused('sound');
}

interface Tracks {
  readonly list: readonly Track[];
  readonly width: number;
  readonly height: number;
}

function readTracks(bytes: Uint8Array, tracks: Element): Tracks {
  const list: Track[] = [];
  let sides: { width: number; height: number } | null = null;
  for (const entry of children(bytes, tracks)) {
    if (entry.id !== ID.trackEntry) continue;
    let number = 0;
    let type = 0;
    let codec = '';
    let encoded = false;
    let codecPrivate: Element | null = null;
    let video: Element | null = null;
    let audio: Element | null = null;
    for (const field of children(bytes, entry)) {
      if (field.id === ID.trackNumber) number = uint(bytes, field);
      else if (field.id === ID.trackType) type = uint(bytes, field);
      else if (field.id === ID.codecId) codec = ascii(bytes, field);
      else if (field.id === ID.codecPrivate) codecPrivate = field;
      else if (field.id === ID.contentEncodings) encoded = true;
      else if (field.id === ID.video) video = field;
      else if (field.id === ID.audio) audio = field;
    }
    if (number < 1 || list.some((track) => track.number === number)) throw new Refused('tracks');
    if (type === TRACK_TYPE_VIDEO) {
      if (sides !== null) throw new Refused('tracks');
      if (codec !== VP9 || encoded || video === null) throw new Refused('video');
      if (codecPrivate !== null && !vp9FeaturesFit(bytes, codecPrivate)) throw new Refused('video');
      sides = readVideo(bytes, video);
      list.push({ number, type: 'video' });
    } else if (type === TRACK_TYPE_AUDIO) {
      if (list.some((track) => track.type === 'audio')) throw new Refused('tracks');
      if (codec !== OPUS || encoded || audio === null) throw new Refused('sound');
      readAudio(bytes, audio);
      list.push({ number, type: 'audio' });
    } else {
      throw new Refused('tracks');
    }
  }
  if (sides === null) throw new Refused('tracks');
  return { list, ...sides };
}

/** A block's track number and where its frame starts, refused for a laced picture frame. */
function readBlock(bytes: Uint8Array, block: Element, tracks: readonly Track[]): Track & { frame: number } {
  const number = vint(bytes, block.start, block.end, false);
  const track = tracks.find((each) => each.number === number.value);
  if (track === undefined) throw new Refused('tracks');
  const flagsAt = block.start + number.length + BLOCK_TIMESTAMP_BYTES;
  const flags = bytes[flagsAt];
  if (flags === undefined || flagsAt >= block.end) throw new Refused('damaged');
  if (track.type === 'video' && (flags & BLOCK_LACING_BITS) !== 0) throw new Refused('video');
  return { ...track, frame: flagsAt + 1 };
}

/** A picture frame's first byte holds VP9's marker and profile 0. */
function checkPictureFrame(bytes: Uint8Array, frame: number, end: number): void {
  const first = bytes[frame];
  if (first === undefined || frame >= end) throw new Refused('video');
  if ((first & VP9_MARKER_AND_PROFILE_MASK) !== VP9_MARKER_PROFILE_0) throw new Refused('video');
}

/** A cluster's timestamp, in the segment's ticks, and how many picture frames it holds. */
function readCluster(
  bytes: Uint8Array,
  cluster: Element,
  tracks: readonly Track[],
): { timestamp: number; pictures: number } {
  let timestamp: number | null = null;
  let pictures = 0;
  for (const child of children(bytes, cluster)) {
    if (child.id === ID.timestamp) timestamp = uint(bytes, child);
    else if (child.id === ID.simpleBlock) {
      const block = readBlock(bytes, child, tracks);
      if (block.type !== 'video') continue;
      checkPictureFrame(bytes, block.frame, child.end);
      pictures++;
    } else if (child.id === ID.blockGroup) {
      let picture = false;
      let additions = false;
      for (const part of children(bytes, child)) {
        if (part.id === ID.blockAdditions) additions = true;
        if (part.id !== ID.block) continue;
        const block = readBlock(bytes, part, tracks);
        if (block.type !== 'video') continue;
        checkPictureFrame(bytes, block.frame, part.end);
        picture = true;
      }
      // A picture's block additions carry its alpha.
      if (picture && additions) throw new Refused('video');
      if (picture) pictures++;
    }
  }
  if (timestamp === null) throw new Refused('damaged');
  return { timestamp, pictures };
}

function readSegment(bytes: Uint8Array, segment: Element): WebmFilm {
  let scale = DEFAULT_TIMESTAMP_SCALE;
  let duration: number | null = null;
  let tracks: Tracks | null = null;
  let infos = 0;
  let cues = false;
  let pictures = 0;
  let lastCluster = 0;
  for (const top of children(bytes, segment)) {
    if (!SEGMENT_CHILDREN.has(top.id)) throw new Refused('extra');
    if (top.id === ID.info) {
      if (++infos > 1) throw new Refused('damaged');
      for (const field of children(bytes, top)) {
        if (field.id === ID.timestampScale) scale = uint(bytes, field);
        else if (field.id === ID.duration) duration = float(bytes, field);
      }
    } else if (top.id === ID.tracks) {
      if (tracks !== null) throw new Refused('tracks');
      tracks = readTracks(bytes, top);
    } else if (top.id === ID.cues) {
      for (const point of children(bytes, top)) cues ||= point.id === ID.cuePoint;
    } else if (top.id === ID.cluster) {
      const cluster = readCluster(bytes, top, tracks?.list ?? []);
      pictures += cluster.pictures;
      lastCluster = Math.max(lastCluster, cluster.timestamp);
    }
  }
  if (tracks === null) throw new Refused('tracks');
  if (pictures === 0) throw new Refused('empty');
  if (scale < 1) throw new Refused('damaged');
  const seconds = duration === null ? Number.NaN : (duration * scale) / NANOSECONDS_PER_SECOND;
  if (duration === null || !Number.isFinite(seconds) || duration <= 0 || duration < lastCluster) {
    throw new Refused('duration');
  }
  if (!cues) throw new Refused('cues');
  return {
    kind: 'film',
    width: tracks.width,
    height: tracks.height,
    seconds,
    sound: tracks.list.some((track) => track.type === 'audio'),
  };
}

/** The film `bytes` hold, or why they hold none the reader accepts. */
export function readWebmFilm(bytes: Uint8Array): WebmReading {
  try {
    const header = readHeader(bytes);
    let segment: Element;
    try {
      segment = element(bytes, header.end, Number.POSITIVE_INFINITY);
    } catch {
      throw new Refused('cut');
    }
    if (segment.id !== ID.segment) throw new Refused('damaged');
    if (segment.end !== bytes.length) throw new Refused('cut');
    return readSegment(bytes, segment);
  } catch (error) {
    if (error instanceof Refused) return { kind: 'refused', reason: error.reason };
    throw error;
  }
}
