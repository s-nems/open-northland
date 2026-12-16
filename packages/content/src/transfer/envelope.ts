import { ASSET_ID_HEX_DIGITS, type AssetId } from '@open-northland/data';
import { type Asset, assetShareOf, type MapAssetFile } from '@open-northland/map-format';
import { gzipParts } from '@open-northland/net-client';
import { MAX_BLOB_BYTES } from '@open-northland/net-protocol';
import { mapAssetsProblem } from '../map-source/asset-check.js';
import type { MapTransferDocuments } from './documents.js';

/**
 * The room envelope's layout, which travels and is cached as its gzip, base64 encoded; the relay
 * limit bounds the compressed bytes. Integers are 32-bit little-endian. A header holds
 * `ENVELOPE_MAGIC`, the version and the byte length of the documents; the documents follow as UTF-8
 * JSON, then each file as its id in ASCII, its byte length and its bytes: every file but the films in
 * `meta.assets` order, then the films that travel in theirs. No file passes through the JSON, and a map
 * whose files do not travel has none after it.
 */
export const ENVELOPE_MAGIC = [0x4f, 0x4e, 0x52, 0x4d];
export const MAP_ENVELOPE_VERSION = 9;
const UINT32_BYTES = 4;
export const ENVELOPE_VERSION_AT = ENVELOPE_MAGIC.length;
export const ENVELOPE_DOCUMENTS_LENGTH_AT = ENVELOPE_VERSION_AT + UINT32_BYTES;
export const ENVELOPE_HEADER_BYTES = ENVELOPE_DOCUMENTS_LENGTH_AT + UINT32_BYTES;
/** One file's header: its id's hex digits, then its byte length. */
export const FILE_LENGTH_AT = ASSET_ID_HEX_DIGITS;
export const FILE_HEADER_BYTES = FILE_LENGTH_AT + UINT32_BYTES;

type HeldFiles = ReadonlyMap<string, MapAssetFile>;

/** The gzip of the envelope of `documents` and `files`, each with its listed id, in their order. */
function mapEnvelopeGzip(
  mapId: string,
  documents: MapTransferDocuments,
  files: readonly (readonly [AssetId, Uint8Array])[],
): Promise<Uint8Array<ArrayBuffer>> {
  const text = new TextEncoder().encode(JSON.stringify({ mapId, ...documents }));
  const header = new Uint8Array(ENVELOPE_HEADER_BYTES);
  const view = new DataView(header.buffer);
  header.set(ENVELOPE_MAGIC);
  view.setUint32(ENVELOPE_VERSION_AT, MAP_ENVELOPE_VERSION, true);
  view.setUint32(ENVELOPE_DOCUMENTS_LENGTH_AT, text.byteLength, true);
  const parts: Uint8Array<ArrayBuffer>[] = [header, text];
  for (const [id, bytes] of files) {
    const entry = new Uint8Array(FILE_HEADER_BYTES);
    entry.set(new TextEncoder().encode(id));
    new DataView(entry.buffer).setUint32(FILE_LENGTH_AT, bytes.byteLength, true);
    parts.push(entry, new Uint8Array(bytes));
  }
  return gzipParts(parts);
}

/** zlib's bound on deflate's output at its default settings, `compressBound`, past the input's own
 *  bytes: deflate keeps a block it cannot shrink stored with a few bytes of framing (RFC 1951 section
 *  3.2.4). */
const ZLIB_BOUND_SLACK = 13;
const zlibGrowth = (bytes: number): number =>
  (bytes >> 12) + (bytes >> 14) + (bytes >> 25) + ZLIB_BOUND_SLACK;

/** The most bytes a film of `bytes` adds to an envelope's gzip, its file header included. */
function filmGzipBytes(bytes: number): number {
  const stored = FILE_HEADER_BYTES + bytes;
  return stored + zlibGrowth(stored);
}

/** Which of `films` fit beside a base gzip of `baseBytes` within the relay limit, taken by their listed
 *  size in their order; a film that does not fit stays behind and the next is tried. */
function filmsThatFit(baseBytes: number, films: readonly Asset[]): Asset[] {
  const fit: Asset[] = [];
  let left = MAX_BLOB_BYTES - baseBytes;
  for (const film of films) {
    const cost = filmGzipBytes(film.bytes);
    if (cost > left) continue;
    fit.push(film);
    left -= cost;
  }
  return fit;
}

/** Why a room envelope's files stay behind, the films with them: the sender's copy of one but a film
 *  fails the checks of an installed map's files, or they and the documents pass the relay limit
 *  together. */
export type FilesLeftOut =
  | { readonly kind: 'damaged'; readonly problem: string }
  | { readonly kind: 'tooLarge' };

/** A film that stays behind while the envelope travels: its sender's copy is damaged or lacks it, no
 *  room was left for it within the relay limit, or every file stayed behind. */
export interface FilmLeftOut {
  readonly id: AssetId;
  readonly reason: 'damaged' | 'tooLarge' | 'withFiles';
}

/** A room envelope's gzip, why its files stayed behind (null when they travel), and the films that
 *  stayed behind in listing order. */
export interface WrittenEnvelope {
  readonly compressed: Uint8Array<ArrayBuffer>;
  readonly leftOut: FilesLeftOut | null;
  readonly filmsLeftOut: readonly FilmLeftOut[];
}

const isFilm = (asset: Asset): boolean => assetShareOf(asset.type) === 'films';

/** The listed files of `assets` as `files` holds them; a caller checked they are held. */
function heldBytes(assets: readonly Asset[], files: HeldFiles): (readonly [AssetId, Uint8Array])[] {
  return assets.flatMap(({ id }) => {
    const file = files.get(id);
    return file === undefined ? [] : [[id, file.bytes] as const];
  });
}

/**
 * The envelope a room sends for `documents` and the `files` its meta document lists in `listing`.
 * Every file but the films travels when all of them pass the checks every receiver runs and fit the
 * relay limit beside the documents; otherwise the documents go alone. Beside them go the films that
 * pass those checks, in listing order while the whole fits: the base is gzipped once to measure it,
 * the films are added by their size, and the whole is gzipped once more, the last film dropped while
 * it still does not fit. Throws when even the documents do not fit.
 */
export async function writeRoomEnvelope(
  mapId: string,
  documents: MapTransferDocuments,
  listing: readonly Asset[],
  files: HeldFiles | null,
): Promise<WrittenEnvelope> {
  const held: HeldFiles = files ?? new Map();
  const films = listing.filter(isFilm);
  const others = listing.filter((asset) => !isFilm(asset));
  const alone = async (leftOut: FilesLeftOut | null): Promise<WrittenEnvelope> => {
    const compressed = await mapEnvelopeGzip(mapId, documents, []);
    if (compressed.byteLength > MAX_BLOB_BYTES) throw new Error('Map envelope exceeds transfer limit');
    return { compressed, leftOut, filmsLeftOut: films.map(({ id }) => ({ id, reason: 'withFiles' })) };
  };
  if (listing.length === 0) return alone(null);
  const problem = mapAssetsProblem(others, held);
  if (problem !== null) return alone({ kind: 'damaged', problem });
  const base = heldBytes(others, held);
  const baseGzip = await mapEnvelopeGzip(mapId, documents, base);
  if (baseGzip.byteLength > MAX_BLOB_BYTES) return alone({ kind: 'tooLarge' });
  const damaged = new Set(films.filter((film) => mapAssetsProblem([film], held) !== null));
  const fit = filmsThatFit(
    baseGzip.byteLength,
    films.filter((film) => !damaged.has(film)),
  );
  let compressed = baseGzip;
  while (fit.length > 0) {
    compressed = await mapEnvelopeGzip(mapId, documents, [...base, ...heldBytes(fit, held)]);
    if (compressed.byteLength <= MAX_BLOB_BYTES) break;
    fit.pop();
    compressed = baseGzip;
  }
  const filmsLeftOut = films.flatMap((film): FilmLeftOut[] => {
    if (fit.includes(film)) return [];
    return [{ id: film.id, reason: damaged.has(film) ? 'damaged' : 'tooLarge' }];
  });
  return { compressed, leftOut: null, filmsLeftOut };
}

/** What a room would send for a map as its editor holds it: the gzip bytes of the documents and every
 *  file but the films, which past `MAX_BLOB_BYTES` leaves all files behind, and the films that stay
 *  behind in listing order. */
export interface EnvelopeMeasure {
  readonly bytes: number;
  readonly filmsLeftOut: readonly AssetId[];
}

/**
 * The measure of the envelope `writeRoomEnvelope` would write for `listing`, without its checks of
 * the files, which the editor ran when they came in, and without its last gzip: `files` holds every
 * listed file but the films, `heldFilms` the films it holds. A file but a film it lacks leaves every
 * file behind, as a damaged one does.
 */
export async function measureRoomEnvelope(
  mapId: string,
  documents: MapTransferDocuments,
  listing: readonly Asset[],
  files: HeldFiles,
  heldFilms: ReadonlySet<string>,
): Promise<EnvelopeMeasure> {
  const films = listing.filter(isFilm);
  const others = listing.filter((asset) => !isFilm(asset));
  const allFilms = films.map(({ id }) => id);
  if (others.some(({ id }) => !files.has(id)))
    return { bytes: (await mapEnvelopeGzip(mapId, documents, [])).byteLength, filmsLeftOut: allFilms };
  const bytes = (await mapEnvelopeGzip(mapId, documents, heldBytes(others, files))).byteLength;
  if (bytes > MAX_BLOB_BYTES) return { bytes, filmsLeftOut: allFilms };
  const fit = new Set(
    filmsThatFit(
      bytes,
      films.filter(({ id }) => heldFilms.has(id)),
    ).map(({ id }) => id),
  );
  return { bytes, filmsLeftOut: allFilms.filter((id) => !fit.has(id)) };
}
