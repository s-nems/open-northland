import { IR_VERSION } from '@open-northland/data/ir-version';
import { CLIENT_BUILD, DATA_PACK } from '@open-northland/platform/build-version';
import type { ContentFetch } from '../url.js';
import type { InstalledMapRecord } from './installed.js';
import type { ListingCache } from './relist.js';

/** How a store makes again what an editor map's record caches of its documents (`listingDue`). */
export interface ListingRefresh {
  /** The build and content version a cache is made by and for. */
  readonly running: { readonly build: string | null; readonly irVersion: number };
  /** The cache of `record`'s map from the documents `fetchFile` serves; null when they do not read
   *  or the content to read them with is not there. */
  rebuilt(record: InstalledMapRecord, fetchFile: ContentFetch): Promise<ListingCache | null>;
}

/**
 * The page's refresh, over the content it serves. The content and the lowering load only once a
 * record is due, so a worker that opens the store and lists no map loads neither.
 */
export function pageListingRefresh(): ListingRefresh {
  return {
    running: { build: CLIENT_BUILD, irVersion: IR_VERSION },
    async rebuilt(record, fetchFile) {
      const [{ rebuiltListing }, { loadIr }, { mapContentNamesOf }] = await Promise.all([
        import('./relist.js'),
        import('../ir/load.js'),
        import('../map/content-names.js'),
      ]);
      const ir = await loadIr();
      const names = ir === null ? null : mapContentNamesOf(ir);
      if (ir === null || names === null) return null;
      return rebuiltListing(record, fetchFile, {
        names,
        rows: ir,
        irVersion: IR_VERSION,
        pack: DATA_PACK,
        build: CLIENT_BUILD,
      });
    },
  };
}
