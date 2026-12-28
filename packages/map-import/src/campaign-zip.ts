import type { AssetId } from '@open-northland/data';
import {
  assetOfSuffix,
  assetRefusals,
  assetSuffix,
  type CampaignDocument,
  type CampaignRefusal,
  type MapAssetFile,
  MapId,
  readCampaignDocument,
  writeCampaignDocument,
} from '@open-northland/map-format';
import { type Zippable, zipSync } from 'fflate';
import { type ArchiveEntry, detectArchiveFormat, type KeepEntry } from './archives/entries.js';
import { unpackZip } from './archives/zip.js';
import { MapImportError } from './errors.js';
import { DEFAULT_IMPORT_LIMITS } from './limits.js';
import { DOCUMENT_LEVEL, noTime, unsafeName } from './map-zip.js';
import { TreeBuilder } from './tree.js';

/**
 * A campaign's one file (CAMPAIGN-FORMAT.md "The campaign file"): its document, its own pictures and
 * the zip of each mission map the receiver may lack, which is the zip the editor writes of that map.
 */
export const CAMPAIGN_DOCUMENT_FILE = 'campaign.json';
/** A picture's file is `campaign` with the suffix a map gives the same asset. */
const PICTURE_STEM = 'campaign';
const MAPS_FOLDER = 'maps/';
const ZIP = '.zip';
/** A campaign's document names at most a few hundred short texts; a design value far above that. */
const MAX_CAMPAIGN_DOCUMENT_BYTES = 1024 * 1024;

/** The largest campaign file read; a larger one is refused unread. */
export const MAX_CAMPAIGN_ZIP_BYTES = DEFAULT_IMPORT_LIMITS.archiveBytes;

/** A campaign with the files its document names and the map zips that travel with it, by map id. */
export interface CampaignFiles {
  readonly campaign: CampaignDocument;
  readonly pictures: ReadonlyMap<AssetId, MapAssetFile>;
  readonly maps: ReadonlyMap<MapId, Uint8Array>;
}

/** `files` as one zip; the same files always give the same bytes. */
export function campaignZip({ campaign, pictures, maps }: CampaignFiles): Uint8Array<ArrayBuffer> {
  const listed = campaign.assets.map(({ id }) => {
    const file = pictures.get(id);
    if (file === undefined) throw new Error(`Campaign picture ${id} has no file`);
    return [id, file] as const;
  });
  // In mission order, so the file never depends on how the caller gathered them.
  const travelling = campaign.missions.flatMap(({ map }) => {
    const zip = maps.get(map);
    return zip === undefined ? [] : [[map, zip] as const];
  });
  return zipped(writeCampaignDocument(campaign), listed, travelling);
}

/** The file of a campaign this build does not read: its `document` as it is stored and every picture
 *  kept with it, without a map. */
export function keptCampaignZip(
  document: unknown,
  pictures: ReadonlyMap<AssetId, MapAssetFile>,
): Uint8Array<ArrayBuffer> {
  return zipped(JSON.stringify(document), [...pictures], []);
}

function zipped(
  document: string,
  pictures: readonly (readonly [AssetId, MapAssetFile])[],
  maps: readonly (readonly [MapId, Uint8Array])[],
): Uint8Array<ArrayBuffer> {
  // Pictures and map zips are compressed already.
  const stored = { level: 0, mtime: noTime() } as const;
  const entries: Zippable = {
    [CAMPAIGN_DOCUMENT_FILE]: [
      new TextEncoder().encode(document),
      { level: DOCUMENT_LEVEL, mtime: noTime() },
    ],
  };
  for (const [id, { type, bytes }] of pictures)
    entries[`${PICTURE_STEM}${assetSuffix({ id, type })}`] = [bytes, stored];
  for (const [map, zip] of maps) entries[`${MAPS_FOLDER}${map}${ZIP}`] = [zip, stored];
  return zipSync(entries) as Uint8Array<ArrayBuffer>;
}

/** Why a file is no campaign the game reads: `noCampaign`, a file without a campaign's document, may
 *  still be a map's. */
export type CampaignZipRefusal = 'noCampaign' | 'tooLarge' | 'damaged' | CampaignRefusal;
export type CampaignZipRead =
  ({ readonly ok: true } & CampaignFiles) | { readonly ok: false; readonly refusal: CampaignZipRefusal };

/** What an entry of a campaign's zip is, by its name; null for one that belongs to none. */
function campaignFileOf(
  name: string,
):
  | { readonly kind: 'document' }
  | { readonly kind: 'picture'; readonly id: AssetId; readonly type: MapAssetFile['type'] }
  | { readonly kind: 'map'; readonly map: MapId }
  | null {
  if (name === CAMPAIGN_DOCUMENT_FILE) return { kind: 'document' };
  if (name.startsWith(PICTURE_STEM)) {
    const asset = assetOfSuffix(name.slice(PICTURE_STEM.length));
    return asset?.type.startsWith('image/') === true ? { kind: 'picture', ...asset } : null;
  }
  if (!name.startsWith(MAPS_FOLDER) || !name.endsWith(ZIP)) return null;
  const map = MapId.safeParse(name.slice(MAPS_FOLDER.length, -ZIP.length));
  return map.success ? { kind: 'map', map: map.data } : null;
}

async function unpackCampaign(bytes: Uint8Array, keep: KeepEntry): Promise<ArchiveEntry[]> {
  return unpackZip(bytes, new TreeBuilder(DEFAULT_IMPORT_LIMITS, 'campaign zip'), keep);
}

/** Whether `bytes` are a zip with a campaign's document at its top, which tells a campaign's file from a
 *  map's. Nothing in it is read, so {@link readCampaignZip} may still refuse it. */
export async function holdsCampaign(bytes: Uint8Array): Promise<boolean> {
  if (detectArchiveFormat(bytes) !== 'zip') return false;
  let found = false;
  try {
    await unpackCampaign(bytes, (name) => {
      found ||= name === CAMPAIGN_DOCUMENT_FILE;
      return false;
    });
  } catch {
    // A broken zip without a campaign in sight is the map import's to refuse.
  }
  return found;
}

/**
 * The campaign a zip of {@link campaignZip} holds, read as hostile input within the import's limits: a
 * map zip no mission names and a picture the document does not list are left out, a listed picture that
 * is missing or not the file its listing names refuses the campaign. The maps are left to the map import. Never throws.
 */
export async function readCampaignZip(bytes: Uint8Array): Promise<CampaignZipRead> {
  const refused = (refusal: CampaignZipRefusal): CampaignZipRead => ({ ok: false, refusal });
  if (bytes.length > MAX_CAMPAIGN_ZIP_BYTES) return refused('tooLarge');
  if (detectArchiveFormat(bytes) !== 'zip') return refused('noCampaign');
  let entries: ArchiveEntry[];
  try {
    const [document] = await unpackCampaign(
      bytes,
      (name, size = 0) => name === CAMPAIGN_DOCUMENT_FILE && size <= MAX_CAMPAIGN_DOCUMENT_BYTES,
    );
    if (document === undefined) return refused('noCampaign');
    entries = await unpackCampaign(bytes, (name) => !unsafeName(name) && campaignFileOf(name) !== null);
  } catch (error) {
    return refused(error instanceof MapImportError && error.kind === 'too-large' ? 'tooLarge' : 'damaged');
  }
  let document: unknown;
  const pictures = new Map<AssetId, MapAssetFile>();
  const maps = new Map<MapId, Uint8Array>();
  for (const entry of entries) {
    const file = campaignFileOf(entry.path);
    if (file?.kind === 'picture') pictures.set(file.id, { type: file.type, bytes: entry.bytes });
    else if (file?.kind === 'map') maps.set(file.map, entry.bytes);
    else if (file?.kind === 'document') {
      try {
        document = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(entry.bytes));
      } catch {
        return refused('damaged');
      }
    }
  }
  const read = readCampaignDocument(document);
  if (!read.ok) return refused(read.refusal);
  const { campaign } = read;
  const listed = new Set(campaign.assets.map((asset) => asset.id));
  for (const id of pictures.keys()) if (!listed.has(id)) pictures.delete(id);
  if (!assetRefusals(campaign.assets, pictures).empty) return refused('damaged');
  const missions = new Set(campaign.missions.map((mission) => mission.map));
  for (const map of maps.keys()) if (!missions.has(map)) maps.delete(map);
  return { ok: true, campaign, pictures, maps };
}
