import { gzipSync } from 'node:zlib';
import { bytesToBase64 } from '@open-northland/data';
import { encodePng } from '@open-northland/formats/png';
import { type Asset, assetIdOf } from '@open-northland/map-format';
import { webmFilm } from '../../../formats/test/fixtures/webm.js';
import { assetFileSuffix } from '../../src/map-source/files.js';
import { verifyMapDocuments } from '../../src/transfer/index.js';
import { metaDocument, scriptDocument } from './catalog-maps.js';
import { noise } from './noise.js';
import { silentOggOpus } from './ogg-opus.js';
import { tinyTerrainDocument } from './world-maps.js';

/** The room envelope written out by hand from its layout (`transfer/envelope.ts`): "ONRM",
 *  version 9 and the documents' byte length as 32-bit little-endian, the documents JSON, then each
 *  file as 16 ASCII hex digits, its length and its bytes. */
const MAGIC = [0x4f, 0x4e, 0x52, 0x4d];
const VERSION = 9;
const HEADER_BYTES = 12;
const ID_BYTES = 16;
const FILE_HEADER_BYTES = 20;
/** What pads an id of fewer bytes, an underscore, which no id holds. */
const PAD = 0x5f;

export const MAP = tinyTerrainDocument();
export const SCRIPT = scriptDocument('island');
export const ORIGIN = { kind: 'user' } as const;
export const islandHandle = () => verifyMapDocuments('island', MAP, SCRIPT);
export const expected = () => ({
  mapId: 'island',
  fingerprint: islandHandle().fingerprint,
  provenance: ORIGIN,
});

/** The island map's documents as the envelope's JSON holds them, with `change` applied. */
export const documents = (change: Record<string, unknown> = {}) => ({
  mapId: 'island',
  map: MAP,
  script: SCRIPT,
  texts: null,
  briefing: null,
  meta: null,
  ...change,
});

/** One file after the documents: its id, the length its header gives (its bytes' by default), its bytes. */
export interface EnvelopeFile {
  readonly id: string;
  readonly length?: number;
  readonly bytes: Uint8Array;
}
export const file = (bytes: Uint8Array, id = assetIdOf(bytes)): EnvelopeFile => ({ id, bytes });

/** The envelope's bytes before gzip: `json` (text or a value), then `files`, under a header whose
 *  fields `header` may change. */
export function payload(
  json: unknown,
  files: readonly EnvelopeFile[] = [],
  header: { readonly magic?: readonly number[]; readonly version?: number; readonly length?: number } = {},
): Uint8Array {
  const text = new TextEncoder().encode(typeof json === 'string' ? json : JSON.stringify(json));
  const size = files.reduce((sum, each) => sum + FILE_HEADER_BYTES + each.bytes.length, 0);
  const bytes = new Uint8Array(HEADER_BYTES + text.length + size);
  const view = new DataView(bytes.buffer);
  bytes.set(header.magic ?? MAGIC);
  view.setUint32(4, header.version ?? VERSION, true);
  view.setUint32(8, header.length ?? text.length, true);
  bytes.set(text, HEADER_BYTES);
  let at = HEADER_BYTES + text.length;
  for (const each of files) {
    const id = new Uint8Array(ID_BYTES).fill(PAD);
    id.set(new TextEncoder().encode(each.id).subarray(0, ID_BYTES));
    bytes.set(id, at);
    view.setUint32(at + ID_BYTES, each.length ?? each.bytes.length, true);
    bytes.set(each.bytes, at + FILE_HEADER_BYTES);
    at += FILE_HEADER_BYTES + each.bytes.length;
  }
  return bytes;
}

/** The transfer text of `payload`'s envelope. */
export const wire = (...args: Parameters<typeof payload>) => bytesToBase64(gzipSync(payload(...args)));

export const PNG = await encodePng({ width: 1, height: 1, rgba: new Uint8Array([0, 0, 0, 255]) });
/** The end chunk every PNG closes with, its length, type and checksum. */
const PNG_END_BYTES = 12;
const CHUNK_OVERHEAD = 12;
/** An ancillary, private chunk type, which a decoder skips. */
const PADDING_CHUNK = [0x72, 0x75, 0x4e, 0x64];
/** A 1 x 1 PNG of exactly `length` bytes, distinct for each `seed`: a chunk the picture check walks
 *  past and never decodes pads it before the end chunk, with zeros or, `noisy`, bytes gzip cannot
 *  shrink. */
export function pictureOf(length: number, seed = 0, noisy = false): Uint8Array {
  const padding = length - PNG.length - CHUNK_OVERHEAD;
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  const at = PNG.length - PNG_END_BYTES;
  bytes.set(PNG.subarray(0, at));
  view.setUint32(at, padding);
  bytes.set(PADDING_CHUNK, at + 4);
  if (noisy) bytes.set(noise(padding, seed + 1), at + 8);
  else view.setUint32(at + 8, seed);
  bytes.set(PNG.subarray(at), at + CHUNK_OVERHEAD + padding);
  return bytes;
}
export const pictureAsset = (bytes: Uint8Array): Asset => ({
  id: assetIdOf(bytes),
  type: 'image/png',
  bytes: bytes.length,
  width: 1,
  height: 1,
});
export const recordingAsset = (bytes: Uint8Array): Asset => ({
  id: assetIdOf(bytes),
  type: 'audio/ogg',
  bytes: bytes.length,
});
/** The EBML ids of a WebM's Segment and of a Void element, which a reader skips (RFC 8794 section
 *  11.3.1), and the eight-byte size the film fixture gives every element. */
const SEGMENT_ID = [0x18, 0x53, 0x80, 0x67];
const VOID_ID = 0xec;
const SIZE_BYTES = 8;
const SIZE_MARKER = 0x01;
/** The synthetic film of the WebM fixture, at exactly `length` bytes, distinct for each `seed`: a Void
 *  element closing its Segment pads it with bytes gzip cannot shrink. */
export function filmOf(length: number, seed = 0): Uint8Array<ArrayBuffer> {
  const film = webmFilm();
  const padding = length - film.length - 1 - SIZE_BYTES;
  const bytes = new Uint8Array(length);
  bytes.set(film);
  const sizeAt = film.findIndex((_, at) => SEGMENT_ID.every((byte, i) => film[at + i] === byte)) + 4;
  const segmentSize = film.length - sizeAt - SIZE_BYTES + 1 + SIZE_BYTES + padding;
  const writeSize = (at: number, size: number) => {
    bytes[at] = SIZE_MARKER;
    for (let i = 1; i < SIZE_BYTES; i++) bytes[at + i] = Math.floor(size / 256 ** (SIZE_BYTES - 1 - i)) % 256;
  };
  writeSize(sizeAt, segmentSize);
  bytes[film.length] = VOID_ID;
  writeSize(film.length + 1, padding);
  bytes.set(noise(padding, seed + 1), film.length + 1 + SIZE_BYTES);
  return bytes;
}
export const filmAsset = (
  bytes: Uint8Array,
  poster: Uint8Array,
  subtitles?: Partial<Record<'pol' | 'eng', Uint8Array>>,
): Asset => ({
  id: assetIdOf(bytes),
  type: 'video/webm',
  bytes: bytes.length,
  poster: assetIdOf(poster),
  ...(subtitles === undefined
    ? {}
    : {
        subtitles: Object.fromEntries(Object.entries(subtitles).map(([lang, vtt]) => [lang, assetIdOf(vtt)])),
      }),
});
/** WebVTT subtitles of one cue reading `line`. */
export const subtitlesOf = (line: string): Uint8Array =>
  new TextEncoder().encode(`WEBVTT\n\n00:00.000 --> 00:01.000\n${line}\n`);
export const subtitlesAsset = (bytes: Uint8Array): Asset => ({
  id: assetIdOf(bytes),
  type: 'text/vtt',
  bytes: bytes.length,
});
export const filesMeta = (assets: readonly Asset[]) => metaDocument('island', { assets: [...assets] });
export const PICTURE = pictureOf(PNG.length + CHUNK_OVERHEAD + 16);
export const RECORDING = silentOggOpus(2);
export const FILES = [
  { asset: pictureAsset(PICTURE), bytes: PICTURE },
  { asset: recordingAsset(RECORDING), bytes: RECORDING },
];

/** A map store serving the island's documents with `meta` and the `files` its meta lists. */
export function storedMap(
  meta: unknown,
  files: readonly { asset: Asset; bytes: Uint8Array }[],
  script: unknown = SCRIPT,
): typeof fetch {
  const served = new Map<string, Uint8Array>([
    ['/maps/island.terrain.json', new TextEncoder().encode(JSON.stringify(MAP))],
    ['/maps/island.script.json', new TextEncoder().encode(JSON.stringify(script))],
    ['/maps/island.meta.json', new TextEncoder().encode(JSON.stringify(meta))],
  ]);
  for (const { asset, bytes } of files) served.set(`/maps/island${assetFileSuffix(asset)}`, bytes);
  return async (path) => {
    const bytes = served.get(String(path));
    return bytes === undefined ? new Response(null, { status: 404 }) : new Response(new Uint8Array(bytes));
  };
}
