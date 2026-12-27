import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import {
  type Campaign,
  MAP_TEXT_LANGUAGES,
  type MapsIndexEntry,
  type MapTextLanguage,
  personTribe,
} from '@open-northland/data';
import {
  assetSuffix,
  CAMPAIGN_PLACE_PARTS,
  type CampaignDocument,
  isEditorMapId,
  LISTING_TYPE_CODES,
  type ListingType,
} from '@open-northland/map-format';
import type { ServedMapParts } from '@open-northland/map-import';
import { type CampaignFiles, readCampaignZip } from '@open-northland/map-import/campaign-zip';
import { collectSourceFiles, DATA_CAMPAIGNS_DIR, type SourceRoots } from '../roots.js';

const ZIP_EXTENSION = '.zip';
/** The frame every campaign's own picture shows under, beside the campaign files. */
const FRAME_FILE = 'frame.png';
/** Where the pictures these campaigns bring are served, under `campaigns/`. */
const PRESENTATION = 'presentation';
const MISSION_LISTING: ListingType = 'campaign';

/** The campaigns the pack carries in the campaign format, and the frame of their pictures. */
export interface PackCampaigns {
  readonly campaigns: readonly CampaignFiles[];
  readonly frame: Uint8Array | undefined;
}

/**
 * Reads `maps/campaigns/`: one campaign editor export, `<campaign id>.zip`, per campaign, in name order,
 * whose missions are maps the pack ships apart, and `frame.png`. Fails the run on any other file.
 */
export async function readPackCampaigns(roots: SourceRoots): Promise<PackCampaigns> {
  const files = await collectSourceFiles(roots, (rel) => rel.startsWith(`${DATA_CAMPAIGNS_DIR}/`));
  const campaigns: CampaignFiles[] = [];
  let frame: Uint8Array | undefined;
  for (const { rel, path } of files) {
    const refuse = (problem: string): never => {
      throw new Error(`${rel}: ${problem}`);
    };
    const bytes = await readFile(path);
    if (rel === `${DATA_CAMPAIGNS_DIR}/${FRAME_FILE}`) {
      frame = bytes;
      continue;
    }
    const read = await readCampaignZip(bytes);
    if (!read.ok) return refuse(`not read as a campaign's zip (${read.refusal})`);
    const { campaign: id } = read.campaign.header;
    // A player's campaign of the same id would share its progress with the shipped one.
    if (isEditorMapId(id)) refuse(`campaign ${id} has an editor's id; one the game ships needs a slug`);
    if (basename(rel) !== `${id}${ZIP_EXTENSION}`)
      refuse(`holds campaign ${id}, so it is named ${id}${ZIP_EXTENSION}`);
    if (read.maps.size > 0) refuse('carries its maps; a shipped campaign names maps the pack ships apart');
    if (read.campaign.missions.length === 0) refuse('has no mission');
    campaigns.push(read);
  }
  if (frame === undefined && campaigns.some(({ campaign }) => campaign.picture.kind === 'own'))
    throw new Error(`${DATA_CAMPAIGNS_DIR}/${FRAME_FILE} is missing`);
  return { campaigns, frame };
}

/** The ids of the maps the pack's campaigns play. */
export function packCampaignMissions({ campaigns }: PackCampaigns): ReadonlySet<string> {
  return new Set(campaigns.flatMap(({ campaign }) => campaign.missions.map(({ map }) => map)));
}

/** `map`, a mission of a pack campaign, taken out of the menus' map lists: the campaign screen alone
 *  starts it, as an original campaign's map. */
export function campaignMissionMap<
  Shipped extends { readonly documents: ServedMapParts['documents']; readonly index: MapsIndexEntry },
>(map: Shipped): Shipped {
  const { meta } = map.documents;
  if (meta.listing.multiplayerOnly === true)
    throw new Error(`campaign mission ${map.index.id} is a map for several players only`);
  return {
    ...map,
    documents: {
      ...map.documents,
      meta: { ...meta, listing: { ...meta.listing, types: [MISSION_LISTING] } },
    },
    index: { ...map.index, mapTypes: [LISTING_TYPE_CODES[MISSION_LISTING]] },
  };
}

/** The languages every one of `maps` has a name in. */
function sharedLanguages(maps: readonly MapsIndexEntry[]): MapTextLanguage[] {
  return MAP_TEXT_LANGUAGES.filter((language) => maps.every((map) => map.name?.[language] !== undefined));
}

function titleIn(title: CampaignDocument['title']): Campaign['title'] {
  return Object.fromEntries(
    MAP_TEXT_LANGUAGES.flatMap((language) =>
      title[language] === undefined ? [] : [[language, title[language]]],
    ),
  );
}

/**
 * The campaign screen's entries of the pack's campaigns, after the `originals` it already lists, with
 * their pictures and the frame written under `<outDir>/campaigns/`. `maps` are the shipped maps' rows.
 */
export async function writePackCampaigns(
  outDir: string,
  campaignsDir: string,
  { campaigns, frame }: PackCampaigns,
  originals: readonly Campaign[],
  maps: readonly MapsIndexEntry[],
): Promise<{ readonly frame?: string; readonly campaigns: readonly Campaign[] }> {
  const publish = async (file: string, bytes: Uint8Array): Promise<string> => {
    const target = join(outDir, campaignsDir, file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes);
    return `/${campaignsDir}/${file}`;
  };
  const rows = new Map(maps.map((map) => [map.id, map]));
  const lastOrder = Math.max(0, ...originals.map((campaign) => campaign.order));
  const entries: Campaign[] = [];
  for (const [index, { campaign, pictures }] of campaigns.entries()) {
    const { campaign: id } = campaign.header;
    const urls = new Map<string, string>();
    for (const asset of campaign.assets) {
      const file = pictures.get(asset.id);
      if (file === undefined) throw new Error(`campaign ${id} lacks picture ${asset.id}`);
      // `.asset-<id>.webp` as a file of its own.
      const name = assetSuffix(asset).slice(1);
      urls.set(asset.id, await publish(`${id}/${PRESENTATION}/${name}`, file.bytes));
    }
    const missions = campaign.missions.map((mission) => {
      const row = rows.get(mission.map);
      if (row === undefined)
        throw new Error(`campaign ${id}: mission ${mission.map} is no map of its own the pack ships`);
      return { mission, row };
    });
    const tribe = personTribe(missions[0]?.row.players);
    entries.push({
      id,
      order: lastOrder + index + 1,
      ...(tribe === undefined ? {} : { tribe }),
      title: titleIn(campaign.title),
      ...(campaign.author === undefined ? {} : { author: campaign.author.name }),
      languages: sharedLanguages(missions.map(({ row }) => row)),
      maps: missions.map(({ row }) => ({ id: row.id })),
      stages: missions.map(({ mission, row }) => ({
        mapId: row.id,
        title: titleIn(mission.title ?? row.name ?? {}),
        x: mission.x / CAMPAIGN_PLACE_PARTS,
        y: mission.y / CAMPAIGN_PLACE_PARTS,
      })),
      ...pictureOf(campaign, originals, urls),
      ...(campaign.logo === undefined
        ? {}
        : {
            logo: Object.fromEntries(
              MAP_TEXT_LANGUAGES.flatMap((language) => {
                const url = urls.get(campaign.logo?.[language] ?? '');
                return url === undefined ? [] : [[language, url]];
              }),
            ),
          }),
      movies: {},
    });
  }
  return {
    ...(frame === undefined ? {} : { frame: await publish(FRAME_FILE, frame) }),
    campaigns: entries,
  };
}

function pictureOf(
  { header, picture }: CampaignDocument,
  originals: readonly Campaign[],
  urls: ReadonlyMap<string, string>,
): Pick<Campaign, 'background' | 'framed'> {
  if (picture.kind === 'own') return { background: urls.get(picture.asset) ?? '', framed: true };
  const shown = originals.find((campaign) => campaign.id === picture.campaign);
  if (shown === undefined)
    throw new Error(
      `campaign ${header.campaign} shows the picture of ${picture.campaign}, which the pack lacks`,
    );
  return { background: shown.background };
}
