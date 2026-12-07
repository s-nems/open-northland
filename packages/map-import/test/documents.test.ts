import { ASSET_MAX_BYTES, assetIdOf, MetaDocument, RECORDING_PROFILES } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { liftMapDocuments, type MapDocumentSources } from '../src/documents.js';
import { MapImportError } from '../src/errors.js';
import { testFolder } from './support/folder.js';

/** An Ogg file of `bytes` bytes, each the same, so only its length and fill tell two apart. */
function ogg(bytes: number, fill = 1): Uint8Array {
  const file = new Uint8Array(bytes).fill(fill);
  file.set(new TextEncoder().encode('OggS'));
  return file;
}

function sources(fields: Partial<MapDocumentSources> = {}): MapDocumentSources {
  return {
    mapId: 'wyspa',
    meta: { name: { pol: 'Wyspa' } },
    provenance: { kind: 'user', folder: 'Wyspa' },
    tables: { pol: { 0: 'Wyspa' } },
    namedTexts: [],
    pageGroups: new Map(),
    cutscenes: [0],
    briefing: {
      pages: {
        pol: {
          '0': [
            { kind: 'callback', args: [2000, 1, 0] },
            { kind: 'callback', args: [2000, 2, 0] },
          ],
        },
      },
      pictures: new Map(),
    },
    recordings: new Map(),
    picture: undefined,
    ...fields,
  };
}

describe('liftMapDocuments', () => {
  it('lists each recording it keeps and gives its pages the recordings, leaving out one over the cap', () => {
    const dir = testFolder();
    const kept = ogg(100);
    const { documents, assets } = liftMapDocuments(
      sources({
        recordings: new Map([
          ['pol:1', kept],
          ['pol:2', ogg(ASSET_MAX_BYTES['audio/ogg'] + 1)],
        ]),
      }),
      dir.folder,
    );
    const id = assetIdOf(kept);
    expect(MetaDocument.parse(documents.meta).assets).toEqual([{ id, type: 'audio/ogg', bytes: 100 }]);
    expect(assets).toEqual(new Map([[id, { type: 'audio/ogg', bytes: kept }]]));
    expect(documents.briefing.pages[0]).toMatchObject({
      converted: { pol: [{ kind: 'voice', asset: id }, { kind: 'voice' }] },
    });
    expect(dir.warnings).toEqual([expect.stringContaining("recording pol:2 is over a map's caps")]);
  });

  it('leaves recordings out, the largest first and equal sizes by id, until the assets fit the map`s caps', () => {
    // An original's recordings are voices, each within the voice profile's 1.5 MiB.
    const full = RECORDING_PROFILES.voice.maxBytes;
    const smaller = full / 2;
    const FULL_RECORDINGS = 16;
    const SMALLER_RECORDINGS = 2;
    const recordings = new Map([
      ...Array.from({ length: FULL_RECORDINGS }, (_, i) => [`pol:${i}`, ogg(full, i)] as const),
      ...Array.from(
        { length: SMALLER_RECORDINGS },
        (_, i) => [`pol:${FULL_RECORDINGS + i}`, ogg(smaller, FULL_RECORDINGS + i)] as const,
      ),
    ]);
    // 16 full and 2 half-size recordings pass 24 MiB by 1.5 MiB: one full one goes, the first by id.
    const firstById = [...recordings.entries()]
      .filter(([, bytes]) => bytes.length === full)
      .map(([key, bytes]) => [key, assetIdOf(bytes)] as const)
      .sort(([, a], [, b]) => (a < b ? -1 : 1))
      .slice(0, 1)
      .map(([key]) => key);
    const dir = testFolder();
    const { assets } = liftMapDocuments(sources({ recordings }), dir.folder);
    expect(assets.size).toBe(FULL_RECORDINGS + SMALLER_RECORDINGS - 1);
    expect(dir.warnings).toEqual(
      firstById.map((key) => expect.stringContaining(`recording ${key} (1.50 MiB)`)),
    );
  });

  it('refuses a map whose pictures alone pass the map`s caps, and one whose documents do not convert', () => {
    const PICTURES = 13;
    const picture = (fill: number) => ({
      png: new Uint8Array(ASSET_MAX_BYTES['image/png']).fill(fill),
      width: 1,
      height: 1,
    });
    const pictures = new Map(Array.from({ length: PICTURES }, (_, i) => [`p${i}.png`, picture(i)] as const));
    const briefing = { pages: {}, pictures };
    const refusal = (fields: Partial<MapDocumentSources>) => {
      try {
        liftMapDocuments(sources(fields), testFolder().folder);
      } catch (error) {
        return error instanceof MapImportError ? error.kind : 'other';
      }
      return 'none';
    };
    expect(refusal({ briefing })).toBe('decode-failed');
    expect(refusal({ mapId: 'Not An Id' })).toBe('decode-failed');
  });
});
