/** Byte builders for synthetic WebM films: EBML elements (RFC 8794) of the Matroska ids (RFC 9559)
 *  a film holds, with VP9 key frame headers and empty Opus packets in place of media. */

type Bytes = readonly number[];

/** An element id as written, its length marker included. */
export const WEBM_ID = {
  ebml: 0x1a45dfa3,
  docType: 0x4282,
  docTypeReadVersion: 0x4285,
  segment: 0x18538067,
  info: 0x1549a966,
  timestampScale: 0x2ad7b1,
  duration: 0x4489,
  tracks: 0x1654ae6b,
  trackEntry: 0xae,
  trackNumber: 0xd7,
  trackType: 0x83,
  codecId: 0x86,
  contentEncodings: 0x6d80,
  video: 0xe0,
  pixelWidth: 0xb0,
  pixelHeight: 0xba,
  displayWidth: 0x54b0,
  alphaMode: 0x53c0,
  audio: 0xe1,
  samplingFrequency: 0xb5,
  channels: 0x9f,
  cues: 0x1c53bb6b,
  cuePoint: 0xbb,
  cueTime: 0xb3,
  cueTrackPositions: 0xb7,
  cueTrack: 0xf7,
  cueClusterPosition: 0xf1,
  cluster: 0x1f43b675,
  timestamp: 0xe7,
  simpleBlock: 0xa3,
  chapters: 0x1043a770,
} as const;

function idBytes(id: number): number[] {
  const bytes: number[] = [];
  for (let rest = id; rest > 0; rest = Math.floor(rest / 256)) bytes.unshift(rest % 256);
  return bytes;
}

/** A size as an eight-byte EBML number, so a test can patch any element's size in place. */
function sizeBytes(size: number): number[] {
  const bytes = [0x01];
  for (let shift = 6; shift >= 0; shift--) bytes.push(Math.floor(size / 256 ** shift) % 256);
  return bytes;
}

export function element(id: number, body: Bytes): number[] {
  return [...idBytes(id), ...sizeBytes(body.length), ...body];
}

export function uintField(id: number, value: number): number[] {
  const bytes: number[] = [];
  for (let rest = value; rest > 0; rest = Math.floor(rest / 256)) bytes.unshift(rest % 256);
  return element(id, bytes.length === 0 ? [0] : bytes);
}

export function floatField(id: number, value: number): number[] {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, value);
  return element(id, [...bytes]);
}

export function stringField(id: number, value: string): number[] {
  return element(
    id,
    [...value].map((char) => char.charCodeAt(0)),
  );
}

/** The header of a VP9 profile 0 key frame (VP9 bitstream specification, section 6.2): marker, profile,
 *  show frame, sync code, BT.601 colour, then its sides less one as 16-bit numbers. */
export function vp9KeyFrame(width: number, height: number): number[] {
  const bits = [1, 0, 0, 0, 0, 0, 1, 0];
  const push = (value: number, count: number) => {
    for (let bit = count - 1; bit >= 0; bit--) bits.push(Math.floor(value / 2 ** bit) % 2);
  };
  push(0x498342, 24);
  push(1, 3);
  push(0, 1);
  push(width - 1, 16);
  push(height - 1, 16);
  push(0, 1);
  while (bits.length % 8 !== 0) bits.push(0);
  const bytes: number[] = [];
  for (let at = 0; at < bits.length; at += 8) {
    bytes.push(bits.slice(at, at + 8).reduce((byte, bit) => byte * 2 + bit, 0));
  }
  return bytes;
}

/** A SimpleBlock of track `track` at `offset` ticks into its cluster, a key frame, unlaced. */
export function simpleBlock(track: number, offset: number, frame: Bytes): number[] {
  const keyFrame = 0x80;
  return element(WEBM_ID.simpleBlock, [
    0x80 | track,
    (offset >> 8) & 0xff,
    offset & 0xff,
    keyFrame,
    ...frame,
  ]);
}

export interface WebmFilmFixture {
  readonly width?: number;
  readonly height?: number;
  readonly videoCodec?: string;
  /** Sound track's codec, rate and channels; null for a silent film. */
  readonly sound?: { readonly codec: string; readonly rate: number; readonly channels: number } | null;
  /** Declared length in milliseconds; null leaves Duration out. */
  readonly durationMs?: number | null;
  /** Cluster timestamps in milliseconds, each with one picture frame. */
  readonly clustersMs?: readonly number[];
  readonly cues?: boolean;
  readonly docType?: string;
  /** Fields added to the picture track's Video element. */
  readonly videoExtra?: Bytes;
  /** Elements added after the Tracks element. */
  readonly topExtra?: Bytes;
}

const VIDEO_TRACK = 1;
const SOUND_TRACK = 2;
/** An Opus packet of one 20 ms SILK frame without data (RFC 6716 section 3.1: TOC config 1, code 0). */
const OPUS_PACKET = [0x08];

/** A synthetic WebM film; by default a valid one, 64x36, two clusters at 0 and 1 s, 2 s long, with
 *  stereo Opus sound. */
export function webmFilm(fixture: WebmFilmFixture = {}): Uint8Array<ArrayBuffer> {
  const width = fixture.width ?? 64;
  const height = fixture.height ?? 36;
  const sound = fixture.sound === undefined ? { codec: 'A_OPUS', rate: 48_000, channels: 2 } : fixture.sound;
  const durationMs = fixture.durationMs === undefined ? 2000 : fixture.durationMs;
  const header = element(WEBM_ID.ebml, [
    ...stringField(WEBM_ID.docType, fixture.docType ?? 'webm'),
    ...uintField(WEBM_ID.docTypeReadVersion, 2),
  ]);
  const info = element(WEBM_ID.info, [
    ...uintField(WEBM_ID.timestampScale, 1_000_000),
    ...(durationMs === null ? [] : floatField(WEBM_ID.duration, durationMs)),
  ]);
  const videoTrack = element(WEBM_ID.trackEntry, [
    ...uintField(WEBM_ID.trackNumber, VIDEO_TRACK),
    ...uintField(WEBM_ID.trackType, 1),
    ...stringField(WEBM_ID.codecId, fixture.videoCodec ?? 'V_VP9'),
    ...element(WEBM_ID.video, [
      ...uintField(WEBM_ID.pixelWidth, width),
      ...uintField(WEBM_ID.pixelHeight, height),
      ...(fixture.videoExtra ?? []),
    ]),
  ]);
  const soundTrack =
    sound === null
      ? []
      : element(WEBM_ID.trackEntry, [
          ...uintField(WEBM_ID.trackNumber, SOUND_TRACK),
          ...uintField(WEBM_ID.trackType, 2),
          ...stringField(WEBM_ID.codecId, sound.codec),
          ...element(WEBM_ID.audio, [
            ...floatField(WEBM_ID.samplingFrequency, sound.rate),
            ...uintField(WEBM_ID.channels, sound.channels),
          ]),
        ]);
  const tracks = element(WEBM_ID.tracks, [...videoTrack, ...soundTrack]);
  const clusters = (fixture.clustersMs ?? [0, 1000]).map((at) =>
    element(WEBM_ID.cluster, [
      ...uintField(WEBM_ID.timestamp, at),
      ...simpleBlock(VIDEO_TRACK, 0, vp9KeyFrame(width, height)),
      ...(sound === null ? [] : simpleBlock(SOUND_TRACK, 0, OPUS_PACKET)),
    ]),
  );
  const firstCluster = info.length + tracks.length + (fixture.topExtra?.length ?? 0);
  const cues =
    fixture.cues === false
      ? []
      : element(WEBM_ID.cues, [
          ...element(WEBM_ID.cuePoint, [
            ...uintField(WEBM_ID.cueTime, 0),
            ...element(WEBM_ID.cueTrackPositions, [
              ...uintField(WEBM_ID.cueTrack, VIDEO_TRACK),
              ...uintField(WEBM_ID.cueClusterPosition, firstCluster),
            ]),
          ]),
        ]);
  const segment = element(WEBM_ID.segment, [
    ...info,
    ...tracks,
    ...(fixture.topExtra ?? []),
    ...clusters.flat(),
    ...cues,
  ]);
  return Uint8Array.from([...header, ...segment]);
}
