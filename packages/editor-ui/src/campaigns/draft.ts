import type { AssetId } from '@open-northland/data';
import type { SaveStamp } from '@open-northland/editor/io';
import {
  CAMPAIGN_FORMAT_VERSION,
  CAMPAIGN_PLACE_PARTS,
  type CampaignDocument,
  type CampaignMission,
  campaignAssetUses,
  MAX_CAMPAIGN_MISSIONS,
  MAX_ROUTE_PLACES,
} from '@open-northland/map-format';

type Asset = CampaignDocument['assets'][number];
type Text = CampaignDocument['title'];
type Language = CampaignDocument['language'];

/** Where new missions land, in rows across the frame's opening, as fractions of the picture: editor design
 *  values. */
const FIRST_PLACE = { x: 0.27, y: 0.3 };
const PLACE_STEP = { x: 0.15, y: 0.12 };
const PLACES_PER_ROW = 4;
const ROWS = 4;

/** A place on the picture, from fractions of its sides, in the document's parts. */
export function placeOf({ x, y }: { readonly x: number; readonly y: number }): { x: number; y: number } {
  const parts = (fraction: number): number =>
    Math.round(Math.min(1, Math.max(0, fraction)) * CAMPAIGN_PLACE_PARTS);
  return { x: parts(x), y: parts(y) };
}

export function newCampaign(spec: {
  readonly id: string;
  readonly made: SaveStamp;
  readonly language: Language;
  readonly title: string;
  readonly picture: CampaignDocument['picture'];
}): CampaignDocument {
  return {
    header: { document: 'campaign', format: CAMPAIGN_FORMAT_VERSION, campaign: spec.id },
    identity: { revision: 1, saved: spec.made },
    title: { [spec.language]: spec.title },
    language: spec.language,
    picture: spec.picture,
    missions: [],
    assets: [],
  };
}

/** `campaign` with map `map` as its last mission; unchanged when it is one already or none more fits. */
export function withMission(campaign: CampaignDocument, map: string): CampaignDocument {
  const { missions } = campaign;
  if (missions.length >= MAX_CAMPAIGN_MISSIONS || missions.some((mission) => mission.map === map))
    return campaign;
  const row = Math.floor(missions.length / PLACES_PER_ROW) % ROWS;
  const place = placeOf({
    x: FIRST_PLACE.x + (missions.length % PLACES_PER_ROW) * PLACE_STEP.x,
    y: FIRST_PLACE.y + row * PLACE_STEP.y,
  });
  return { ...campaign, missions: [...missions, { map, ...place }] };
}

export function withoutMission(campaign: CampaignDocument, map: string): CampaignDocument {
  return withOrder(
    campaign,
    campaign.missions.filter((mission) => mission.map !== map),
  );
}

/** `campaign` with its missions as `missions`. A route laid from another mission than the one that now comes
 *  before is dropped. */
function withOrder(campaign: CampaignDocument, missions: readonly CampaignMission[]): CampaignDocument {
  const before = (of: readonly CampaignMission[]) =>
    new Map(of.map(({ map }, index) => [map, of[index - 1]?.map]));
  const [was, is] = [before(campaign.missions), before(missions)];
  return {
    ...campaign,
    missions: missions.map((mission) => {
      if (was.get(mission.map) === is.get(mission.map)) return mission;
      const { way: _way, ...rest } = mission;
      return rest;
    }),
  };
}

/** `campaign` with mission `map` one place earlier (-1) or later (1) in play order. */
export function reordered(campaign: CampaignDocument, map: string, by: -1 | 1): CampaignDocument {
  const missions = [...campaign.missions];
  const from = missions.findIndex((mission) => mission.map === map);
  const [moved] = missions.slice(from, from + 1);
  const to = from + by;
  if (from < 0 || moved === undefined || to < 0 || to >= missions.length) return campaign;
  missions.splice(from, 1);
  missions.splice(to, 0, moved);
  return withOrder(campaign, missions);
}

function changed(
  campaign: CampaignDocument,
  map: string,
  change: (mission: CampaignMission) => CampaignMission,
): CampaignDocument {
  return {
    ...campaign,
    missions: campaign.missions.map((mission) => (mission.map === map ? change(mission) : mission)),
  };
}

/** `campaign` with mission `map` at `place`, fractions of the picture's sides. */
export function placed(
  campaign: CampaignDocument,
  map: string,
  place: { readonly x: number; readonly y: number },
): CampaignDocument {
  return changed(campaign, map, (mission) => ({ ...mission, ...placeOf(place) }));
}

/** `campaign` with the route into mission `map` led through `way`, in fractions of the picture's sides; none
 *  for the route the game bows by itself. */
export function routed(
  campaign: CampaignDocument,
  map: string,
  way: readonly { readonly x: number; readonly y: number }[],
): CampaignDocument {
  return changed(campaign, map, ({ way: _way, ...mission }) =>
    way.length === 0 ? mission : { ...mission, way: way.slice(0, MAX_ROUTE_PLACES).map(placeOf) },
  );
}

/** `text` with `written` in `language`, none for blank words; undefined once no language holds any. */
function withText(text: Text | undefined, language: Language, written: string): Text | undefined {
  const { [language]: _old, ...rest } = text ?? {};
  const next = written.trim() === '' ? rest : { ...rest, [language]: written.trim() };
  return Object.keys(next).length === 0 ? undefined : next;
}

/** `campaign` titled `written` in `language`. The title of the campaign's own language is never blank:
 *  blank words leave it as it was. */
export function titled(campaign: CampaignDocument, language: Language, written: string): CampaignDocument {
  const title = withText(campaign.title, language, written);
  return title?.[campaign.language] === undefined ? campaign : { ...campaign, title };
}

/** `campaign` with mission `map` named `written` in `language`; blank words give the map's own name back. */
export function missionTitled(
  campaign: CampaignDocument,
  map: string,
  language: Language,
  written: string,
): CampaignDocument {
  return changed(campaign, map, ({ title: old, ...mission }) => {
    const title = withText(old, language, written);
    return title === undefined ? mission : { ...mission, title };
  });
}

export function authored(campaign: CampaignDocument, name: string): CampaignDocument {
  const { author: _old, ...rest } = campaign;
  return name.trim() === '' ? rest : { ...rest, author: { name: name.trim() } };
}

const listing = (campaign: CampaignDocument, asset: Asset): Asset[] => [
  ...campaign.assets.filter(({ id }) => id !== asset.id),
  asset,
];

/** `campaign` over its own picture `asset`. */
export function withOwnPicture(campaign: CampaignDocument, asset: Asset): CampaignDocument {
  return { ...campaign, picture: { kind: 'own', asset: asset.id }, assets: listing(campaign, asset) };
}

/** `campaign` with `asset` as its title picture in `language`, null for the written title. */
export function withLogo(
  campaign: CampaignDocument,
  language: Language,
  asset: Asset | null,
): CampaignDocument {
  const { logo: old, ...rest } = campaign;
  const { [language]: _old, ...others } = old ?? {};
  const logo: Partial<Record<string, AssetId>> =
    asset === null ? others : { ...others, [language]: asset.id };
  return {
    ...rest,
    ...(Object.keys(logo).length === 0 ? {} : { logo }),
    ...(asset === null ? {} : { assets: listing(campaign, asset) }),
  };
}

/** `campaign` as a save writes it: one revision on, listing only the pictures it shows. */
export function saved(campaign: CampaignDocument, stamp: SaveStamp): CampaignDocument {
  const used = campaignAssetUses(campaign);
  return {
    ...campaign,
    identity: { revision: campaign.identity.revision + 1, saved: stamp },
    assets: campaign.assets.filter((asset) => used.has(asset.id)),
  };
}
