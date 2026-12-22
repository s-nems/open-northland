import { loweringRowsOf } from '@open-northland/map-format';
import { ownMapsIndexRow } from '@open-northland/map-import/index-entry';
import type { ContentIr } from '../ir/rows.js';
import { type MapSelectItem, mapItem } from '../map-source/listing.js';
import { deliveredMapPicture, readVerifiedMapDocuments, type VerifiedMapDocuments } from './documents.js';

/** The map card of a room's verified copy, its delivered menu picture showing from an object URL
 *  while the listing lives. */
export interface VerifiedMapListing {
  readonly item: MapSelectItem;
  dispose(): void;
}

/**
 * The map details item a member reads from the room's verified map when their own map lists lack
 * it: its documents make the listing row, its delivered menu picture shows from an object URL.
 * Null for a copy without the meta, texts, briefing or script the row is read from.
 */
export function verifiedMapListing(handle: VerifiedMapDocuments, ir: ContentIr): VerifiedMapListing | null {
  const { meta, texts, briefing, script } = readVerifiedMapDocuments(handle);
  if (meta === null || texts === null || briefing === null || script === null) return null;
  let item: MapSelectItem;
  try {
    item = mapItem(
      ownMapsIndexRow(
        { script, documents: { meta, texts, briefing }, content: loweringRowsOf(ir) },
        handle.fingerprint,
      ),
    );
  } catch {
    return null;
  }
  const picture = deliveredMapPicture(handle);
  if (picture !== null && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const url = URL.createObjectURL(new Blob([new Uint8Array(picture.bytes)], { type: picture.type }));
    return {
      item: { ...item, picture: true, pictureUrl: url },
      dispose: () => URL.revokeObjectURL(url),
    };
  }
  // A copy without its delivered picture has no served file the card could show.
  const { pictureUrl: _served, ...rest } = item;
  return { item: { ...rest, picture: false }, dispose: () => undefined };
}
