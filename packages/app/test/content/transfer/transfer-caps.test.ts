import { gzipSync } from 'node:zlib';
import { bytesToBase64 } from '@open-northland/data';
import { ASSET_MAX_BYTES, MAX_MAP_ASSET_BYTES, MAX_MAP_ASSETS } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { heldMapAssets } from '../../../src/content/transfer/documents.js';
import {
  decodeMapTransfer,
  deliveredMapFiles,
  encodeMapTransfer,
  loadVerifiedMapDocuments,
  MAX_MAP_TRANSFER_BYTES,
  readVerifiedMapDocuments,
  verifyMapDocuments,
} from '../../../src/content/transfer/index.js';
import { scriptDocument } from '../../support/catalog-maps.js';
import {
  documents,
  expected,
  file,
  filesMeta,
  MAP,
  ORIGIN as origin,
  PICTURE,
  pictureAsset,
  pictureOf,
  storedMap,
  wire,
} from '../../support/map-envelope.js';
import { incompressibleText } from '../../support/noise.js';

/** The longest documents JSON a received envelope holds, computed by hand: the 64 MiB document cap and
 *  1 KiB of the JSON's own keys. */
const DOCUMENTS_JSON_BOUND = 67_109_888;
/** The most bytes a received envelope inflates to, computed by hand: its 12-byte header, the documents
 *  JSON at its bound, the 24 MiB of a map's files and a 20-byte header for each of 512 files. */
const ENVELOPE_INFLATE_BOUND = 92_285_964;
/** Where a gzip member's trailer declares its inflated size (RFC 1952 ISIZE), from its end. */
const GZIP_ISIZE_FROM_END = 4;
/** How far past the bound a lying member inflates, more than the last chunks the trailer check sees. */
const LIE_PAST_BOUND_BYTES = 1024 * 1024;
const MIB = 1024 * 1024;

/** The island's documents JSON padded with whitespace between its tokens to `length` bytes. */
function paddedDocuments(length: number): string {
  const text = JSON.stringify(documents());
  return `{${' '.repeat(length - text.length)}${text.slice(1)}`;
}

describe('a room envelope at its caps', () => {
  it('inflates an envelope up to its bound and never a byte past it, whatever its trailer declares', async () => {
    // At the bound the envelope is read on and refused for its zero header, past it never read.
    const atBound = bytesToBase64(gzipSync(Buffer.alloc(ENVELOPE_INFLATE_BOUND)));
    await expect(decodeMapTransfer(atBound, expected())).rejects.toThrow(/does not match room/);
    const past = bytesToBase64(gzipSync(Buffer.alloc(ENVELOPE_INFLATE_BOUND + 1)));
    await expect(decodeMapTransfer(past, expected())).rejects.toThrow(/inflates past/);
    const lying = gzipSync(Buffer.alloc(ENVELOPE_INFLATE_BOUND + LIE_PAST_BOUND_BYTES));
    const trailer = new DataView(lying.buffer, lying.byteOffset, lying.byteLength);
    trailer.setUint32(lying.byteLength - GZIP_ISIZE_FROM_END, 1, true);
    await expect(decodeMapTransfer(bytesToBase64(lying), expected())).rejects.toThrow(/inflates past/);
  }, 30_000);

  it('hands the JSON parser documents up to their own bound and never a byte more', async () => {
    const atBound = wire(paddedDocuments(DOCUMENTS_JSON_BOUND));
    await expect(decodeMapTransfer(atBound, expected())).resolves.toMatchObject({ mapId: 'island' });
    const past = wire(paddedDocuments(DOCUMENTS_JSON_BOUND + 1));
    await expect(decodeMapTransfer(past, expected())).rejects.toThrow(/exceed their bound/);
  }, 30_000);

  it('takes as many files as a map may list, holding exactly the bytes they may hold', async () => {
    const count = MAX_MAP_ASSETS;
    const share = Math.floor(MAX_MAP_ASSET_BYTES / count);
    const sizes = Array.from({ length: count }, (_, at) =>
      at === 0 ? MAX_MAP_ASSET_BYTES - share * (count - 1) : share,
    );
    const pictures = sizes.map((size, at) => pictureOf(size, at));
    const atCaps = pictures.map(pictureAsset);
    const received = await decodeMapTransfer(
      wire(
        documents({ meta: filesMeta(atCaps) }),
        pictures.map((bytes) => file(bytes)),
      ),
      expected(),
    );
    expect((await heldMapAssets(received))?.size).toBe(count);
    // One file more than a map may list is refused before it is read.
    const extra = file(pictureOf(PICTURE.length, count));
    await expect(
      decodeMapTransfer(
        wire(documents({ meta: filesMeta(atCaps) }), [...pictures.map((bytes) => file(bytes)), extra]),
        expected(),
      ),
    ).rejects.toThrow(/too many files/);
    const largest = pictureOf(ASSET_MAX_BYTES['image/png']);
    await expect(
      decodeMapTransfer(
        wire(documents({ meta: filesMeta([pictureAsset(largest)]) }), [file(largest)]),
        expected(),
      ),
    ).resolves.toBeTruthy();
  }, 60_000);

  it('sends the documents alone when they and the files pass the relay limit together', async () => {
    const pictureBytes = ASSET_MAX_BYTES['image/png'];
    const pictures = Array.from({ length: MAX_MAP_ASSET_BYTES / pictureBytes }, (_, at) =>
      pictureOf(pictureBytes, at, true),
    );
    const files = pictures.map((bytes) => ({ asset: pictureAsset(bytes), bytes }));
    // Words gzip keeps at about three quarters of their length: the documents fit alone, not with the files.
    const words = { section: 'playermisc', key: 'text', values: [incompressibleText(12 * MIB)] };
    const script = scriptDocument('island', { unparsed: [words] });
    const meta = filesMeta(files.map((each) => each.asset));
    const local = await loadVerifiedMapDocuments('island', storedMap(meta, files, script));
    if (local === null) throw new Error('no local map');
    const heard: unknown[] = [];
    const blob = await encodeMapTransfer(local, origin, { filesLeftOut: (reason) => heard.push(reason) });
    expect(heard).toEqual([{ kind: 'tooLarge' }]);
    const received = await decodeMapTransfer(blob, { ...expected(), fingerprint: local.fingerprint });
    expect(readVerifiedMapDocuments(received).meta?.assets).toHaveLength(pictures.length);
    expect(deliveredMapFiles(received)).toBeNull();
  }, 60_000);

  it('can retain a large local document while refusing its relay envelope', async () => {
    const script = scriptDocument('island', {
      unparsed: [
        {
          section: 'playermisc',
          key: 'text',
          values: [incompressibleText(MAX_MAP_TRANSFER_BYTES + MAX_MAP_TRANSFER_BYTES / 2)],
        },
      ],
    });
    const source = verifyMapDocuments('island', MAP, script);
    expect(source.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    await expect(encodeMapTransfer(source, origin)).rejects.toThrow(/envelope exceeds/);
  }, 60_000);
});
