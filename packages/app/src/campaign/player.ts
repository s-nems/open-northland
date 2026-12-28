import type { ShippedCampaigns } from '@open-northland/content/campaign/shipped';
import { campaignStore } from '@open-northland/content/campaign/store';
import { loadMapSources, type MapSource } from '@open-northland/content/map-source/index';
import {
  type LocalizedText,
  MAP_TEXT_LANGUAGES,
  type MapTextLanguage,
  personTribe,
} from '@open-northland/data';
import { type CampaignDocument, missionPlace } from '@open-northland/map-format';
import { diag } from '@open-northland/platform/log';
import type { ListedCampaign, UnplayableMission } from './catalog.js';

/** Object URLs of the campaigns' own pictures by asset id, which names a picture by its bytes; they live
 *  as long as the page. */
const pictureUrls = new Map<string, Promise<string | undefined>>();

function pictureUrl(campaign: string, asset: string): Promise<string | undefined> {
  const read = async (): Promise<string | undefined> => {
    const file = await campaignStore()
      ?.picture(campaign, asset)
      .catch(() => null);
    if (file) return URL.createObjectURL(new Blob([file.bytes.slice()], { type: file.type }));
    // The next list asks for it again.
    pictureUrls.delete(asset);
    return undefined;
  };
  const url = pictureUrls.get(asset) ?? read();
  pictureUrls.set(asset, url);
  return url;
}

/** The languages of `record` the game knows, as its texts are typed. */
function known<Value>(record: { readonly [code: string]: Value | undefined }) {
  const values: Partial<Record<MapTextLanguage, Value>> = {};
  for (const language of MAP_TEXT_LANGUAGES) {
    const value = record[language];
    if (value !== undefined) values[language] = value;
  }
  return values;
}

/** The campaigns the player made or loaded that hold a mission, by title. */
export async function loadPlayerCampaigns(shipped: ShippedCampaigns): Promise<readonly ListedCampaign[]> {
  const store = campaignStore();
  if (store === null) return [];
  try {
    const { campaigns } = await store.list();
    const offered = campaigns.filter((campaign) => campaign.missions.length > 0);
    if (offered.length === 0) return [];
    const sources = new Map((await loadMapSources()).map((source) => [source.entry.id, source]));
    const after = Math.max(0, ...shipped.campaigns.map((campaign) => campaign.order));
    const listed = await Promise.all(offered.map((campaign) => listedCampaign(campaign, sources, shipped)));
    const name = (campaign: ListedCampaign): string => Object.values(campaign.title)[0] ?? campaign.id;
    return listed
      .sort((a, b) => name(a).localeCompare(name(b)) || a.id.localeCompare(b.id))
      .map((campaign, index) => ({ ...campaign, order: after + index + 1 }));
  } catch (error) {
    diag.warn('content', "the player's campaigns are unavailable", { error: String(error) });
    return [];
  }
}

/** Why the game does not start the map of `source`, null for one it plays. */
function unplayable(source: MapSource | undefined): UnplayableMission | null {
  if (source === undefined) return 'missing';
  if (source.stale || source.refused?.kind === 'newer') return 'otherVersion';
  return source.refused === undefined ? null : 'missing';
}

async function listedCampaign(
  document: CampaignDocument,
  sources: ReadonlyMap<string, MapSource>,
  shipped: ShippedCampaigns,
): Promise<ListedCampaign> {
  const { campaign: id } = document.header;
  const { picture } = document;
  const missions = document.missions.map((mission) => ({ mission, source: sources.get(mission.map) }));
  const names = missions.flatMap(({ source }) =>
    source?.entry.name === undefined ? [] : [source.entry.name],
  );
  const languages = MAP_TEXT_LANGUAGES.filter((language) =>
    names.every((name) => name[language] !== undefined),
  );
  const own = MAP_TEXT_LANGUAGES.find((language) => language === document.language);
  const game =
    picture.kind === 'game'
      ? shipped.campaigns.find((campaign) => campaign.id === picture.campaign)
      : undefined;
  // A picture this device lacks leaves the map bare, never the campaign out.
  const shown = game ?? shipped.campaigns[0];
  const background = picture.kind === 'own' ? await pictureUrl(id, picture.asset) : shown?.background;
  const logos = await Promise.all(
    Object.entries(known(document.logo ?? {})).map(async ([language, asset]) => {
      const url = await pictureUrl(id, asset);
      return url === undefined ? [] : [[language, url] as const];
    }),
  );
  const logo = Object.fromEntries(logos.flat());
  const title = (text: LocalizedText | undefined, mapId: string): LocalizedText =>
    text !== undefined && Object.keys(text).length > 0 ? text : { eng: mapId };
  const tribe = personTribe(missions[0]?.source?.entry.players);
  return {
    id,
    community: true,
    order: 0,
    ...(tribe === undefined ? {} : { tribe }),
    title: title(known(document.title), id),
    ...(document.author === undefined ? {} : { author: document.author.name }),
    languages: names.length > 0 && languages.length > 0 ? languages : [own ?? 'eng'],
    maps: document.missions.map(({ map }) => ({ id: map })),
    stages: missions.map(({ mission, source }) => ({
      mapId: mission.map,
      title: title(mission.title === undefined ? source?.entry.name : known(mission.title), mission.map),
      ...missionPlace(mission),
    })),
    background: background ?? '',
    ...(picture.kind === 'own' || shown?.framed === true
      ? { framed: true as const, frame: shipped.frame }
      : {}),
    ...(Object.keys(logo).length === 0 ? {} : { logo }),
    movies: {},
    unplayable: new Map(
      missions.flatMap(({ mission, source }) => {
        const why = unplayable(source);
        return why === null ? [] : [[mission.map, why] as const];
      }),
    ),
  };
}
