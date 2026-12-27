import { AssetId } from '@open-northland/data';
import {
  type CampaignDocument,
  type MapAssetFile,
  readCampaignDocument,
  writeCampaignDocument,
} from '@open-northland/map-format';
import { inTransaction, openDb } from '@open-northland/platform/idb';
import { quotaExceeded } from '../map-source/storage.js';

/** What the store holds: the campaigns this build reads, and the ids of those it does not, which stay
 *  stored and can still be written to a file. */
export interface CampaignShelf {
  readonly campaigns: readonly CampaignDocument[];
  readonly unread: readonly string[];
}

/** A stored campaign's document as it lies, and its pictures. */
export interface KeptCampaign {
  readonly document: unknown;
  readonly pictures: ReadonlyMap<AssetId, MapAssetFile>;
}

/** How a write ended: stored, refused because the held campaign is not the one it was made over,
 *  refused for want of room, or failed otherwise. */
export type CampaignPut = 'stored' | 'changed' | 'full' | 'failed';

/**
 * The campaigns the player made or loaded, apart from their maps, which the map store holds. They are
 * an author's own work: a document this build does not read stays stored with its pictures.
 */
export interface CampaignStore {
  list(): Promise<CampaignShelf>;
  /** Stores `campaign` with the `pictures` its document lists; one held already may be left out, and a
   *  campaign with one neither brought nor held is refused as failed. `over` is the campaign the store must
   *  hold, as it was read or written last, null where none may be held: two copies of one campaign may share
   *  a revision. Never rejects. */
  put(
    campaign: CampaignDocument,
    pictures: ReadonlyMap<AssetId, MapAssetFile>,
    over: CampaignDocument | null,
  ): Promise<CampaignPut>;
  picture(campaign: string, asset: AssetId): Promise<MapAssetFile | null>;
  /** Campaign `id` as it is stored, read by this build or not; null for one the store does not hold. */
  kept(id: string): Promise<KeptCampaign | null>;
  remove(id: string): Promise<boolean>;
}

const DB_NAME = 'open-northland-campaigns';
const DOCUMENTS = 'documents';
/** Pictures by campaign and asset id, so a list reads none. */
const PICTURES = 'pictures';
const STORES = [DOCUMENTS, PICTURES];

/** `inTransaction` over the campaigns' database; a write completes only once on the device. */
async function inCampaigns<T>(mode: IDBTransactionMode, run: (txn: IDBTransaction) => T): Promise<T> {
  const db = await openDb(DB_NAME, (created) => {
    for (const store of STORES) created.createObjectStore(store);
  });
  return inTransaction(db, STORES, mode, run, mode === 'readwrite' ? 'strict' : 'default');
}

/** Every picture key of campaign `id`: an array sorts after any string. */
const picturesOf = (id: string): IDBKeyRange => IDBKeyRange.bound([id], [id, []]);

/** Whether the store holds `over`, null for no campaign at all; never for one this build does not read. */
function holds(stored: unknown, over: CampaignDocument | null): boolean {
  if (stored === undefined || over === null) return stored === undefined && over === null;
  const read = readCampaignDocument(stored);
  return read.ok && writeCampaignDocument(read.campaign) === writeCampaignDocument(over);
}

function storedPicture(stored: Partial<MapAssetFile> | undefined): MapAssetFile | null {
  return stored?.bytes instanceof Uint8Array && stored.type !== undefined
    ? { type: stored.type, bytes: stored.bytes }
    : null;
}

/** The campaigns in the page's IndexedDB, on the desktop too; null where the page has none. */
export function campaignStore(): CampaignStore | null {
  return typeof indexedDB === 'undefined' ? null : browserCampaignStore();
}

function browserCampaignStore(): CampaignStore {
  return {
    async list() {
      const [documents, keys] = await inCampaigns('readonly', (txn) => [
        txn.objectStore(DOCUMENTS).getAll(),
        txn.objectStore(DOCUMENTS).getAllKeys(),
      ]);
      const campaigns: CampaignDocument[] = [];
      const unread: string[] = [];
      for (const [at, stored] of documents.result.entries()) {
        const read = readCampaignDocument(stored);
        if (read.ok) campaigns.push(read.campaign);
        else unread.push(String(keys.result[at]));
      }
      return { campaigns, unread };
    },
    async put(campaign, pictures, over) {
      const { campaign: campaignId } = campaign.header;
      let changed = false;
      try {
        await inCampaigns('readwrite', (txn) => {
          const documents = txn.objectStore(DOCUMENTS);
          const held = documents.get(campaignId);
          held.onsuccess = () => {
            changed = !holds(held.result, over);
            if (changed) return;
            documents.put(campaign, campaignId);
            const files = txn.objectStore(PICTURES);
            const listed = new Set<string>(campaign.assets.map((asset) => asset.id));
            const stored = files.getAllKeys(picturesOf(campaignId));
            stored.onsuccess = () => {
              const kept = new Set(stored.result.map((key) => (Array.isArray(key) ? String(key[1]) : '')));
              // A document whose picture is nowhere would never open whole again: nothing of it is written.
              if ([...listed].some((id) => !kept.has(id) && !pictures.has(id))) {
                txn.abort();
                return;
              }
              for (const id of kept) if (!listed.has(id)) files.delete([campaignId, id]);
            };
            // A view of a larger buffer would be stored with all of it.
            for (const [asset, { type, bytes }] of pictures)
              if (listed.has(asset)) files.put({ type, bytes: bytes.slice() }, [campaignId, asset]);
          };
        });
        return changed ? 'changed' : 'stored';
      } catch (error) {
        return quotaExceeded(error) ? 'full' : 'failed';
      }
    },
    async picture(campaign, asset) {
      const request = await inCampaigns('readonly', (txn) =>
        txn.objectStore(PICTURES).get([campaign, asset]),
      );
      return storedPicture(request.result);
    },
    async kept(id) {
      const [document, keys, files] = await inCampaigns('readonly', (txn) => [
        txn.objectStore(DOCUMENTS).get(id),
        txn.objectStore(PICTURES).getAllKeys(picturesOf(id)),
        txn.objectStore(PICTURES).getAll(picturesOf(id)),
      ]);
      if (document.result === undefined) return null;
      const pictures = new Map<AssetId, MapAssetFile>();
      for (const [at, key] of keys.result.entries()) {
        const asset = AssetId.safeParse(Array.isArray(key) ? key[1] : undefined);
        const file = storedPicture(files.result[at]);
        if (asset.success && file !== null) pictures.set(asset.data, file);
      }
      return { document: document.result, pictures };
    },
    async remove(id) {
      try {
        await inCampaigns('readwrite', (txn) => {
          txn.objectStore(DOCUMENTS).delete(id);
          txn.objectStore(PICTURES).delete(picturesOf(id));
        });
        return true;
      } catch {
        return false;
      }
    },
  };
}
