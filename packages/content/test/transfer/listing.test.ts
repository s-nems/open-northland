import { describe, expect, it, vi } from 'vitest';
import { decodeMapTransfer } from '../../src/transfer/codec.js';
import { verifyMapDocuments } from '../../src/transfer/documents.js';
import { verifiedMapListing } from '../../src/transfer/listing.js';
import { briefingDocument, metaDocument, textsDocument } from '../support/catalog-maps.js';
import {
  documents,
  expected,
  file,
  MAP,
  PICTURE,
  pictureAsset,
  SCRIPT,
  wire,
} from '../support/map-envelope.js';

const WORDS = {
  texts: textsDocument('island'),
  briefing: briefingDocument('island'),
};
const META = metaDocument('island', {
  title: { pol: 'Wyspa' },
  description: { pol: 'Opis mapy' },
  listing: { types: ['multiplayer'], roomDefaults: { oreYield: 3 } },
  picture: pictureAsset(PICTURE).id,
  assets: [pictureAsset(PICTURE)],
});

describe('the room map card of a delivered map', () => {
  it('lists the verified map from its documents and shows its delivered picture while it lives', async () => {
    const received = await decodeMapTransfer(
      wire(documents({ meta: META, ...WORDS }), [file(PICTURE)]),
      expected(),
    );
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:map-picture');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    try {
      const listing = verifiedMapListing(received, { tribes: [] });
      expect(listing?.item).toMatchObject({
        kind: 'map',
        id: 'island',
        title: 'Wyspa',
        picture: true,
        pictureUrl: 'blob:map-picture',
        minimap: false,
        roomDefaults: { oreYield: 3 },
      });
      expect(listing?.item.description).toMatchObject({ text: 'Opis mapy' });
      expect(create).toHaveBeenCalledOnce();
      listing?.dispose();
      expect(revoke).toHaveBeenCalledWith('blob:map-picture');
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('shows no picture when the room copy came without its menu picture', () => {
    const bare = verifyMapDocuments('island', MAP, SCRIPT, { meta: META, ...WORDS });
    const listing = verifiedMapListing(bare, { tribes: [] });
    expect(listing?.item.picture).toBe(false);
    expect(listing?.item).not.toHaveProperty('pictureUrl');
  });

  it('is null for a copy without the documents a listing row is read from', () => {
    const bare = verifyMapDocuments('island', MAP, SCRIPT);
    expect(verifiedMapListing(bare, { tribes: [] })).toBeNull();
  });
});
