import type { CampaignStore } from '@open-northland/content/campaign/store';
import { mapAssetsProblem } from '@open-northland/content/map-source/asset-check';
import type { CopyStamp } from '@open-northland/editor/io';
import {
  type CampaignDocument,
  isEditorMapId,
  type MapAssetFile,
  type MetaDocument,
  placedTextDocument,
  readCampaignDocument,
  writeCampaignDocument,
} from '@open-northland/map-format';
import {
  type CampaignZipRefusal,
  campaignZip,
  keptCampaignZip,
  MAX_CAMPAIGN_ZIP_BYTES,
  readCampaignZip,
} from '@open-northland/map-import/campaign-zip';
import { readMapZipMeta } from '@open-northland/map-import/map-zip';
import type { ImportOutcome, LibraryClient } from '../library/client.js';
import type { HeldMap, ImportFailure, ImportWay } from '../library/protocol.js';

/** A campaign's file, and the missions whose maps it does not bring: maps of the author's that could not
 *  be read, or maps from the catalogue, which their catalogue gives. */
export interface CampaignExport {
  readonly zip: Uint8Array<ArrayBuffer>;
  /** `all` for a campaign this build does not read, whose missions it cannot name. */
  readonly without: readonly string[] | 'all';
}

/** Campaign `id` of the store as one file, with the maps the author made; null where it cannot be read,
 *  `tooLarge` where no game would read the file back. `ships` tells the maps every copy of the game holds. */
export async function exportCampaign(
  id: string,
  deps: {
    readonly store: CampaignStore;
    readonly worker: Pick<LibraryClient, 'exportZip'>;
    readonly own: (mapId: string) => boolean;
    readonly ships: (mapId: string) => boolean;
  },
): Promise<CampaignExport | 'tooLarge' | null> {
  const kept = await deps.store.kept(id);
  if (kept === null) return null;
  const read = readCampaignDocument(kept.document);
  if (!read.ok) return { zip: keptCampaignZip(kept.document, kept.pictures), without: 'all' };
  const maps = new Map<string, Uint8Array>();
  const without: string[] = [];
  for (const { map } of read.campaign.missions) {
    if (deps.ships(map)) continue;
    const written = deps.own(map) ? await deps.worker.exportZip(map) : null;
    if (written?.kind === 'zip') maps.set(map, written.zip);
    else without.push(map);
  }
  const zip = campaignZip({ campaign: read.campaign, pictures: kept.pictures, maps });
  return zip.length > MAX_CAMPAIGN_ZIP_BYTES ? 'tooLarge' : { zip, without };
}

/** A mission whose map the library did not take, and why, null for a held map it may not replace. */
export interface FailedMap {
  readonly map: string;
  /** The title the map's file carries, null where it cannot be read. */
  readonly title: MetaDocument['title'] | null;
  readonly failure: ImportFailure | null;
}

/** How reading a campaign's file ended. */
export type CampaignImport =
  | {
      readonly kind: 'loaded';
      readonly campaign: CampaignDocument;
      readonly failed: readonly FailedMap[];
      /** The mission open in the editor, left as it is though the file holds another copy. */
      readonly openKept: string | null;
    }
  | { readonly kind: 'cancelled' }
  | {
      readonly kind: 'refused';
      readonly why: CampaignZipRefusal | 'heldUnread' | 'changed' | 'full' | 'failed';
      /** Whether maps of the file are in the library all the same. */
      readonly mapsTaken: boolean;
    };

/** The title map `map` carries in its `zip`. */
async function titleIn(map: string, zip: Uint8Array): Promise<MetaDocument['title'] | null> {
  const meta = await readMapZipMeta(zip);
  if (meta === null) return null;
  try {
    const read = placedTextDocument('meta', JSON.parse(meta.text), map);
    return read.ok ? read.document.title : null;
  } catch {
    return null;
  }
}

export interface CampaignImportDeps {
  readonly store: CampaignStore;
  readonly worker: Pick<LibraryClient, 'importZip'>;
  readonly copyStamp: () => CopyStamp | null;
  readonly openMapId: () => string | null;
  /** Whether the file's campaign takes the place of the differing one held under its id. */
  readonly replaceCampaign: (held: CampaignDocument, incoming: CampaignDocument) => Promise<boolean>;
  /** Whether the file's maps take the place of the differing ones held, which stay as versions. */
  readonly replaceMaps: (held: readonly HeldMap[]) => Promise<boolean>;
}

/**
 * Reads the campaign of `file` with the maps that travel in it. A map keeps its id, by which the campaign
 * names it, so none is taken as a copy: one the library holds unchanged stays, and the differing ones are
 * asked about together. The campaign is stored last, once its maps are.
 */
export async function importCampaign(file: Blob, deps: CampaignImportDeps): Promise<CampaignImport> {
  let mapsTaken = false;
  const refused = (why: Extract<CampaignImport, { kind: 'refused' }>['why']): CampaignImport => ({
    kind: 'refused',
    why,
    mapsTaken,
  });
  if (file.size > MAX_CAMPAIGN_ZIP_BYTES) return refused('tooLarge');
  const read = await readCampaignZip(new Uint8Array(await file.arrayBuffer()));
  if (!read.ok) return refused(read.refusal);
  const { campaign, pictures, maps } = read;
  const files = new Map<string, MapAssetFile>(pictures);
  if (mapAssetsProblem(campaign.assets, files) !== null) return refused('damaged');
  const { campaign: id } = campaign.header;
  // A slug is a campaign the game ships: a file under one would share its progress.
  if (!isEditorMapId(id)) return refused('invalid');
  const kept = await deps.store.kept(id);
  let over: CampaignDocument | null = null;
  if (kept !== null) {
    const held = readCampaignDocument(kept.document);
    // A held campaign this build does not read stays as it is.
    if (!held.ok) return refused('heldUnread');
    over = held.campaign;
    const same = writeCampaignDocument(over) === writeCampaignDocument(campaign);
    if (!same && !(await deps.replaceCampaign(over, campaign))) return { kind: 'cancelled' };
  }

  const copy = maps.size === 0 ? null : deps.copyStamp();
  if (maps.size > 0 && copy === null) return refused('failed');
  const failed: FailedMap[] = [];
  const differing: HeldMap[] = [];
  let openKept: string | null = null;
  if (copy !== null) {
    const fail = async (map: string, zip: Uint8Array, failure: ImportFailure | null): Promise<void> => {
      failed.push({ map, title: await titleIn(map, zip), failure });
    };
    /** Reads one map, a worker that broke off counted as a refusal; what the library holds of it, if asked. */
    const take = async (map: string, zip: Uint8Array, way: ImportWay): Promise<HeldMap | null> => {
      const outcome = await deps.worker.importZip(new Blob([zip.slice()]), way, copy, []).catch(
        (error: unknown): ImportOutcome => ({
          kind: 'refused',
          failure: { kind: 'failed', message: String(error) },
        }),
      );
      if (outcome.kind === 'imported') mapsTaken = true;
      if (outcome.kind === 'refused') await fail(map, zip, outcome.failure);
      return outcome.kind === 'held' ? outcome.held : null;
    };
    for (const [map, zip] of maps) {
      const held = await take(map, zip, { kind: 'mission', map, open: deps.openMapId() });
      if (held === null) continue;
      if (held.comparison.verdict === 'identical' && !held.binned) continue;
      if (map === deps.openMapId()) openKept = map;
      else if (held.replaceable) differing.push(held);
      else await fail(map, zip, null);
    }
    if (differing.length > 0 && (await deps.replaceMaps(differing)))
      for (const { mapId, revision } of differing) {
        const zip = maps.get(mapId);
        if (zip !== undefined) await take(mapId, zip, { kind: 'replace', over: revision });
      }
  }
  const put = await deps.store.put(campaign, pictures, over);
  return put === 'stored' ? { kind: 'loaded', campaign, failed, openKept } : refused(put);
}
