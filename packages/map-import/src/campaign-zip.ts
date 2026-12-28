import type { AssetId } from '@open-northland/data';
import {
  assetRefusals,
  assetSuffix,
  type CampaignDocument,
  type CampaignRefusal,
  type MapAssetFile,
  type MapId,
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
 * A campaign's one file (CAMPAIGN-FORMAT.md "The file"): its document, its own pictures and
 * the zip of each mission map the receiver may lack, which is the zip the editor writes of that map.
 */
export const CAMPAIGN_DOCUMENT_FILE = 'campaign.json';
/** A picture's file is `campaign` with the suffix a map gives the same asset. */
const PICTURE_STEM = 'campaign';
const pictureFile = (asset: { readonly id: AssetId; readonly type: MapAssetFile['type'] }): string =>
  `${PICTURE_STEM}${assetSuffix(asset)}`;
const mapFile = (map: MapId): string => `maps/${map}.zip`;
/** The document at the top of a zip, or in a folder there. */
const DOCUMENT_PATH = /^(?:[^/]+\/)?campaign\.json$/;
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
  for (const [id, { type, bytes }] of pictures) entries[pictureFile({ id, type })] = [bytes, stored];
  for (const [map, zip] of maps) entries[mapFile(map)] = [zip, stored];
  return zipSync(entries) as Uint8Array<ArrayBuffer>;
}

/** Why a file is no campaign the game reads: `noCampaign`, a file without a campaign's document, may
 *  still be a map's. */
export type CampaignZipRefusal = 'noCampaign' | 'tooLarge' | 'damaged' | CampaignRefusal;
export type CampaignZipRead =
  ({ readonly ok: true } & CampaignFiles) | { readonly ok: false; readonly refusal: CampaignZipRefusal };

async function unpackCampaign(bytes: Uint8Array, keep: KeepEntry): Promise<ArchiveEntry[]> {
  return unpackZip(bytes, new TreeBuilder(DEFAULT_IMPORT_LIMITS, 'campaign zip'), keep);
}

/** The folder of a zip its campaign lies in: empty at the top, `<name>/` where a player unpacked the file
 *  and packed its folder again; null for a zip without one campaign. */
async function campaignFolder(bytes: Uint8Array): Promise<string | null> {
  const folders: string[] = [];
  await unpackCampaign(bytes, (name) => {
    if (DOCUMENT_PATH.test(name) && !unsafeName(name))
      folders.push(name.slice(0, -CAMPAIGN_DOCUMENT_FILE.length));
    return false;
  });
  const [folder, ...others] = folders.includes('') ? [''] : folders;
  return folder === undefined || others.length > 0 ? null : folder;
}

/** Whether `bytes` are a zip with a campaign's document, which tells a campaign's file from a map's.
 *  Nothing in it is read, so {@link readCampaignZip} may still refuse it. */
export async function holdsCampaign(bytes: Uint8Array): Promise<boolean> {
  if (detectArchiveFormat(bytes) !== 'zip') return false;
  // A broken zip is the map import's to refuse.
  return (await campaignFolder(bytes).catch(() => null)) !== null;
}

/**
 * The campaign a zip of {@link campaignZip} holds, read as hostile input within the import's limits: its
 * document first, then only the files that names. A listed picture that is missing or not the file its
 * listing names refuses the campaign. The maps are left to the map import. Never throws.
 */
export async function readCampaignZip(bytes: Uint8Array): Promise<CampaignZipRead> {
  const refused = (refusal: CampaignZipRefusal): CampaignZipRead => ({ ok: false, refusal });
  if (bytes.length > MAX_CAMPAIGN_ZIP_BYTES) return refused('tooLarge');
  if (detectArchiveFormat(bytes) !== 'zip') return refused('noCampaign');
  try {
    const folder = await campaignFolder(bytes);
    if (folder === null) return refused('noCampaign');
    const at = `${folder}${CAMPAIGN_DOCUMENT_FILE}`;
    const [document] = await unpackCampaign(
      bytes,
      (name, size = 0) => name === at && size <= MAX_CAMPAIGN_DOCUMENT_BYTES,
    );
    if (document === undefined) return refused('tooLarge');
    const read = readCampaignDocument(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(document.bytes)),
    );
    if (!read.ok) return refused(read.refusal);
    const { campaign } = read;
    const named = new Set([
      ...campaign.assets.map((asset) => `${folder}${pictureFile(asset)}`),
      ...campaign.missions.map(({ map }) => `${folder}${mapFile(map)}`),
    ]);
    const entries = await unpackCampaign(bytes, (name) => named.has(name));
    const files = new Map(entries.map((entry) => [entry.path.slice(folder.length), entry.bytes]));
    const pictures = new Map<AssetId, MapAssetFile>();
    for (const asset of campaign.assets) {
      const file = files.get(pictureFile(asset));
      if (file !== undefined) pictures.set(asset.id, { type: asset.type, bytes: file });
    }
    if (!assetRefusals(campaign.assets, pictures).empty) return refused('damaged');
    const maps = new Map<MapId, Uint8Array>();
    for (const { map } of campaign.missions) {
      const zip = files.get(mapFile(map));
      if (zip !== undefined) maps.set(map, zip);
    }
    return { ok: true, campaign, pictures, maps };
  } catch (error) {
    return refused(error instanceof MapImportError && error.kind === 'too-large' ? 'tooLarge' : 'damaged');
  }
}
