import { AssetId, MAX_AUTHOR_CHARS } from '@open-northland/data';
import { z } from 'zod';
import { MapAssets } from './assets.js';
import { boundedLists } from './bounded.js';
import { LanguageCode, languageRecord, writeMapDocument } from './canonical.js';
import { MAP_ID_LENGTH, MapId } from './ids.js';
import { MAX_REVISION, MAX_TITLE_CHARS, Release } from './meta.js';
import { mapText } from './texts/document.js';

/**
 * A campaign: a row of whole maps played one after another (CAMPAIGN-FORMAT.md). It names its missions
 * by map id and holds no map; each mission keeps its own sub-maps, script and texts.
 */
export const CAMPAIGN_FORMAT_VERSION = 1;

/** The most missions one campaign holds, a design value: six times the longest original campaign. */
export const MAX_CAMPAIGN_MISSIONS = 64;
/** The most places one route leads through between two missions, a design value. */
export const MAX_ROUTE_PLACES = 12;
/** A mission's place on the campaign map is counted in this many parts of the framed picture's sides. */
export const CAMPAIGN_PLACE_PARTS = 10_000;

/** A campaign's id: the lowercase UUID v4 the editor gives, or the slug of one the data pack ships. */
export const CampaignId = z.string().regex(new RegExp(`^[a-z0-9][a-z0-9_-]{0,${MAP_ID_LENGTH - 1}}$`));
export type CampaignId = z.infer<typeof CampaignId>;

const Part = z.number().int().min(0).max(CAMPAIGN_PLACE_PARTS);
const Title = mapText(MAX_TITLE_CHARS);

export const CampaignMission = z.strictObject({
  map: MapId,
  /** The mission's name on the campaign map; the map's own title when absent. */
  title: Title.optional(),
  x: Part,
  y: Part,
  /** The places the route from the mission before leads through, in its order; none for the route the game
   *  bows by itself. */
  way: z
    .array(z.strictObject({ x: Part, y: Part }))
    .min(1)
    .max(MAX_ROUTE_PLACES)
    .optional(),
});
export type CampaignMission = z.infer<typeof CampaignMission>;

/** What the frame of the campaign map holds: the picture of a campaign the game ships, by its id, or a
 *  picture of the campaign's own. */
const CampaignPicture = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('game'), campaign: CampaignId }),
  z.strictObject({ kind: z.literal('own'), asset: AssetId }),
]);
export type CampaignPicture = z.infer<typeof CampaignPicture>;

const CampaignShape = z
  .strictObject({
    header: z.strictObject({
      document: z.literal('campaign'),
      format: z.literal(CAMPAIGN_FORMAT_VERSION),
      campaign: CampaignId,
    }),
    identity: z.strictObject({
      /** 1 on creation, one more on every save that changes the document. */
      revision: z.number().int().min(1).max(MAX_REVISION),
      saved: z.strictObject({ release: Release, at: z.iso.datetime({ precision: 0 }) }),
    }),
    title: Title,
    author: z.strictObject({ name: z.string().min(1).max(MAX_AUTHOR_CHARS) }).optional(),
    /** The language the title must carry. */
    language: LanguageCode,
    picture: CampaignPicture,
    /** The title drawn as a picture, per language: shown in place of the written title. */
    logo: languageRecord(AssetId).optional(),
    /** In play order; the first is open from the start and winning one opens the next. */
    missions: z.array(CampaignMission).max(MAX_CAMPAIGN_MISSIONS),
    assets: MapAssets,
  })
  .superRefine((campaign, ctx) => {
    if (campaign.title[campaign.language] === undefined)
      ctx.addIssue({ code: 'custom', path: ['title'], message: 'lacks the campaign language' });
    const maps = campaign.missions.map((mission) => mission.map);
    if (new Set(maps).size !== maps.length)
      ctx.addIssue({ code: 'custom', path: ['missions'], message: 'a map is a mission twice' });
    if (campaign.missions[0]?.way !== undefined)
      ctx.addIssue({ code: 'custom', path: ['missions', 0, 'way'], message: 'no route leads to the first' });
    const pictures = new Set(
      campaign.assets.filter((asset) => asset.type.startsWith('image/')).map((asset) => asset.id),
    );
    if (pictures.size !== campaign.assets.length)
      ctx.addIssue({ code: 'custom', path: ['assets'], message: 'only pictures belong to a campaign' });
    for (const id of campaignAssetUses(campaign))
      if (!pictures.has(id))
        ctx.addIssue({ code: 'custom', path: ['assets'], message: `lacks picture ${id}` });
  });
export const CampaignDocument = boundedLists(CampaignShape);
export type CampaignDocument = z.infer<typeof CampaignDocument>;

/** The pictures of its own a campaign shows: its map picture and its drawn titles. */
export function campaignAssetUses(
  campaign: Pick<CampaignDocument, 'picture' | 'logo'>,
): ReadonlySet<AssetId> {
  const logos = Object.values(campaign.logo ?? {}).filter((id): id is AssetId => id !== undefined);
  return new Set(campaign.picture.kind === 'own' ? [campaign.picture.asset, ...logos] : logos);
}

/** Where `mission` and its route stand, as fractions of the framed picture's sides. */
export function missionPlace({ x, y, way }: Pick<CampaignMission, 'x' | 'y' | 'way'>) {
  const place = (at: { readonly x: number; readonly y: number }) => ({
    x: at.x / CAMPAIGN_PLACE_PARTS,
    y: at.y / CAMPAIGN_PLACE_PARTS,
  });
  return { ...place({ x, y }), ...(way === undefined ? {} : { way: way.map(place) }) };
}

/** Why a campaign's document is not read: made by a newer release of the format, or no campaign. */
export type CampaignRefusal = 'newer' | 'invalid';

/** `value`, a document as JSON, as this build's campaign. */
export function readCampaignDocument(
  value: unknown,
):
  | { readonly ok: true; readonly campaign: CampaignDocument }
  | { readonly ok: false; readonly refusal: CampaignRefusal } {
  const read = CampaignDocument.safeParse(value);
  if (read.success) return { ok: true, campaign: read.data };
  const header = z.looseObject({
    header: z.looseObject({ document: z.literal('campaign'), format: z.number() }),
  });
  const envelope = header.safeParse(value);
  const newer = envelope.success && envelope.data.header.format > CAMPAIGN_FORMAT_VERSION;
  return { ok: false, refusal: newer ? 'newer' : 'invalid' };
}

/** The document's text in canonical form, so equal campaigns give equal files. */
export function writeCampaignDocument(campaign: CampaignDocument): string {
  return writeMapDocument(CampaignDocument, campaign);
}
