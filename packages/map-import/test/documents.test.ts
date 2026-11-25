import { ASSET_MAX_BYTES, assetIdOf, MetaDocument } from '@open-northland/data/map-format';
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
    script: undefined,
    tables: { pol: { 0: 'Wyspa' } },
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
    expect(documents.briefing.pages[0]).toMatchObject({ voices: { pol: { '1': id } } });
    expect(dir.warnings).toEqual([expect.stringContaining("recording pol:2 is over a map's caps")]);
  });

  it('refuses a map whose assets together pass the map`s cap', () => {
    const recordings = new Map(
      Array.from({ length: 17 }, (_, i) => [`pol:${i}`, ogg(ASSET_MAX_BYTES['audio/ogg'], i)] as const),
    );
    expect(() => liftMapDocuments(sources({ recordings }), testFolder().folder)).toThrow(MapImportError);
  });
});
