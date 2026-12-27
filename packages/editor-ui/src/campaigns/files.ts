import type { CampaignStore } from '@open-northland/content/campaign/store';
import { mapAssetsProblem } from '@open-northland/content/map-source/asset-check';
import type { CopyStamp } from '@open-northland/editor/io';
import {
  type CampaignDocument,
  isEditorMapId,
  type MapAssetFile,
  readCampaignDocument,
} from '@open-northland/map-format';
import {
  type CampaignZipRefusal,
  campaignZip,
  keptCampaignZip,
  MAX_CAMPAIGN_ZIP_BYTES,
  readCampaignZip,
} from '@open-northland/map-import/campaign-zip';
import type { LibraryClient } from '../library/client.js';
import type { HeldMap } from '../library/protocol.js';

/** A campaign's file, and the missions whose maps it does not bring: maps of the author's that could not
 *  be read, or maps from the catalogue, which their catalogue gives. */
export interface CampaignExport {
  readonly zip: Uint8Array<ArrayBuffer>;
  readonly without: readonly string[];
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
  if (!read.ok) return { zip: keptCampaignZip(kept.document, kept.pictures), without: [] };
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

/** How reading a campaign's file ended. */
export type CampaignImport =
  | {
      readonly kind: 'loaded';
      readonly campaign: CampaignDocument;
      /** The missions whose maps the library did not take. */
      readonly failed: readonly string[];
      /** The mission open in the editor, left as it is though the file holds another copy. */
      readonly openKept: string | null;
    }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'refused'; readonly why: CampaignZipRefusal | 'changed' | 'full' | 'failed' };

export interface CampaignImportDeps {
  readonly store: CampaignStore;
  readonly worker: Pick<LibraryClient, 'importZip'>;
  readonly copyStamp: () => CopyStamp | null;
  readonly openMapId: () => string | null;
  /** Whether the file's campaign takes the place of the one held under its id. */
  readonly replaceCampaign: (held: CampaignDocument) => Promise<boolean>;
  /** Whether the file's maps take the place of the differing ones held, which stay as versions. */
  readonly replaceMaps: (held: readonly HeldMap[]) => Promise<boolean>;
}

/**
 * Reads the campaign of `file` with the maps that travel in it. A map keeps its id, by which the campaign
 * names it, so none is taken as a copy: one the library holds unchanged stays, and the differing ones are
 * asked about together. The campaign is stored last, once its maps are.
 */
export async function importCampaign(file: Blob, deps: CampaignImportDeps): Promise<CampaignImport> {
  if (file.size > MAX_CAMPAIGN_ZIP_BYTES) return { kind: 'refused', why: 'tooLarge' };
  const read = await readCampaignZip(new Uint8Array(await file.arrayBuffer()));
  if (!read.ok) return { kind: 'refused', why: read.refusal };
  const { campaign, pictures, maps } = read;
  const files = new Map<string, MapAssetFile>(pictures);
  if (mapAssetsProblem(campaign.assets, files) !== null) return { kind: 'refused', why: 'damaged' };
  const { campaign: id } = campaign.header;
  // A slug is a campaign the game ships: a file under one would share its progress.
  if (!isEditorMapId(id)) return { kind: 'refused', why: 'invalid' };
  const kept = await deps.store.kept(id);
  let over: CampaignDocument | null = null;
  if (kept !== null) {
    const held = readCampaignDocument(kept.document);
    // A campaign of a newer release stays as it is.
    if (!held.ok) return { kind: 'refused', why: 'newer' };
    if (!(await deps.replaceCampaign(held.campaign))) return { kind: 'cancelled' };
    over = held.campaign;
  }

  const copy = maps.size === 0 ? null : deps.copyStamp();
  if (maps.size > 0 && copy === null) return { kind: 'refused', why: 'failed' };
  const failed: string[] = [];
  const differing: HeldMap[] = [];
  let openKept: string | null = null;
  if (copy !== null) {
    const take = (zip: Uint8Array, way: Parameters<LibraryClient['importZip']>[1]) =>
      deps.worker.importZip(new Blob([zip.slice()]), way, copy, []);
    for (const [map, zip] of maps) {
      const outcome = await take(zip, { kind: 'own', open: deps.openMapId() });
      if (outcome.kind === 'refused') failed.push(map);
      else if (outcome.kind === 'imported') {
        if (outcome.map.mapId !== map) failed.push(map);
      } else if (outcome.held.mapId !== map) failed.push(map);
      else if (outcome.held.comparison.verdict !== 'identical' || outcome.held.binned) {
        if (map === deps.openMapId()) openKept = map;
        else if (outcome.held.replaceable) differing.push(outcome.held);
      }
    }
    if (differing.length > 0 && (await deps.replaceMaps(differing)))
      for (const { mapId, revision } of differing) {
        const zip = maps.get(mapId);
        const outcome = zip && (await take(zip, { kind: 'replace', over: revision }));
        if (outcome?.kind !== 'imported') failed.push(mapId);
      }
  }
  const put = await deps.store.put(campaign, pictures, over);
  return put === 'stored' ? { kind: 'loaded', campaign, failed, openKept } : { kind: 'refused', why: put };
}
