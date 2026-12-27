import { copyFile, mkdir, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type Campaign,
  CampaignIndex,
  isSourceLanguage,
  LANGUAGES,
  type LocalizedText,
  type MapsIndexEntry,
  type MapTextLanguage,
  OVERLAY_LANGUAGES,
  PACK_LANGUAGES,
} from '@open-northland/data';
import {
  type ConversionTables,
  type ConvertedMap,
  convertMapFolder,
  findMapFolders,
  type MapDatTerrainFile,
  type MapTree,
  NO_IMPORT_LIMITS,
  type SubMapPlace,
  treeFromFolder,
} from '@open-northland/map-import';
import type { CampaignFilmSource, CampaignSource } from '../../../../scripts/data-pack.mjs';
import { pipelineOpus } from '../opus.js';
import { reportNote } from '../report.js';
import { readSourceFile, type SourceRoots } from '../roots.js';
import { correctMapStrings } from '../string-corrections.js';
import { mapOverlaySource } from './maps/index.js';
import { type PackCampaigns, writePackCampaigns } from './pack-campaigns.js';

/** Served at `/campaigns/<id>/`, the root `campaigns-index.json` names its pictures and films under. */
export const CAMPAIGNS_DIR = 'campaigns';
const CAMPAIGN_INDEX_VERSION = 4;

/** Where the pack keeps its campaigns, beside the base tree. */
const PACK_CAMPAIGNS_DIR = 'campaigns';

/** One campaign of the pack and the maps it converted to, before any joins another as a sub-map. */
export interface ConvertedCampaign {
  readonly source: CampaignSource;
  readonly maps: readonly ConvertedMap[];
}

/** A campaign map keeps its pack folder name under a campaign prefix, so two games' slots never collide. */
export function campaignMapId(campaignId: string, mapId: string): string {
  return `${campaignId}-${mapId}`;
}

/** One campaign map's files as a map tree, read through the corrections: its folder and the key the
 *  converter takes. */
export interface CampaignMapTree {
  readonly folder: string;
  readonly tree: MapTree;
  readonly key: string;
}

/** Reads one campaign map's shared files and every language layer into one map folder; `include`
 *  narrows the lower-cased logical paths read. */
export async function readCampaignMapTree(
  roots: SourceRoots,
  packRoot: string,
  campaign: CampaignSource,
  map: CampaignSource['maps'][number],
  include: (path: string) => boolean = () => true,
): Promise<CampaignMapTree> {
  const folder = `${PACK_CAMPAIGNS_DIR}/${campaign.id}/${map.id}`;
  const mapDir = join(packRoot, PACK_CAMPAIGNS_DIR, campaign.id, 'maps', map.id);
  const sources = new Map<string, string>();
  for (const files of [map.shared, ...Object.values(map.locales)])
    for (const [logical, source] of Object.entries(files))
      if (include(`${folder}/${logical}`.toLowerCase())) sources.set(`${folder}/${logical}`, source);
  const tree = await treeFromFolder(
    sources.keys(),
    (rel) => readSourceFile(roots, join(mapDir, sources.get(rel) ?? rel), rel),
    NO_IMPORT_LIMITS,
  );
  const [key, ...others] = findMapFolders(tree);
  if (key === undefined || others.length > 0) throw new Error(`${folder}: expected exactly one map folder`);
  return { folder, tree, key };
}

/** Converts one map from its shared files and every language layer, all languages in one map. A
 *  source-language overlay is refused: campaign text keeps the corrections. */
async function convertCampaignMap(
  roots: SourceRoots,
  packRoot: string,
  campaign: CampaignSource,
  map: CampaignSource['maps'][number],
  tables: ConversionTables,
  synthesizeMinimap: ((terrain: MapDatTerrainFile) => Promise<Uint8Array | undefined>) | undefined,
): Promise<ConvertedMap> {
  const { folder, tree, key } = await readCampaignMapTree(roots, packRoot, campaign, map);
  const stringCorrections = roots.mapStringCorrections;
  const overlays = mapOverlaySource(roots, false);
  const converted = await convertMapFolder(tree, key, {
    id: campaignMapId(campaign.id, map.id),
    provenance: 'mod',
    limits: NO_IMPORT_LIMITS,
    opus: pipelineOpus,
    ...(roots.corrections === undefined
      ? {}
      : {
          correctCifLines: roots.corrections.correctCifLines,
          correctObjects: roots.corrections.correctObjects,
          shippedFile: roots.corrections.shipped,
        }),
    ...(synthesizeMinimap === undefined ? {} : { minimap: synthesizeMinimap }),
    tables,
    ...(stringCorrections === undefined
      ? {}
      : { correctStrings: (id, strings) => correctMapStrings(stringCorrections, id, strings) }),
    ...(overlays === undefined ? {} : { overlays }),
    onWarning: reportNote,
  });
  const named = converted.documents.meta.listing.campaignMission?.campaign;
  if (named !== campaign.campaignId)
    throw new Error(`${folder}: map.cif names campaign ${named}, not ${campaign.campaignId}`);
  return converted;
}

/** Copies one pack file of the campaign into `campaigns/<id>/` and returns the URL the app fetches it at. */
async function publish(packRoot: string, outDir: string, campaignId: string, file: string): Promise<string> {
  const target = join(outDir, CAMPAIGNS_DIR, campaignId, file);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(join(packRoot, PACK_CAMPAIGNS_DIR, campaignId, file), target);
  return `/${CAMPAIGNS_DIR}/${campaignId}/${file}`;
}

/** The repository's authored subtitles, resolved from this stage file so any working directory works. */
const SUBTITLE_ROOT = fileURLToPath(new URL('../../../../translations/', import.meta.url));

/**
 * Publishes each authored `.srt` for a film slot from `translations/<lang>/campaigns/<id>/films/<slot>.srt`
 * into ignored `content/campaigns/<id>/films/<lang>/<slot>.srt`, returning the per-language URLs the
 * `Movie.subtitles` map records. A language without a file is omitted; a slot with none returns
 * undefined. The generated `campaigns-index.json` is not committed, so no subtitle text enters the repo.
 */
async function publishSubtitles(
  outDir: string,
  campaignId: string,
  slot: string,
): Promise<Partial<Record<MapTextLanguage, string>> | undefined> {
  const subtitles: Partial<Record<MapTextLanguage, string>> = {};
  for (const language of LANGUAGES) {
    const source = join(SUBTITLE_ROOT, language, 'campaigns', campaignId, 'films', `${slot}.srt`);
    try {
      await stat(source);
    } catch {
      continue;
    }
    const target = join(outDir, CAMPAIGNS_DIR, campaignId, 'films', language, `${slot}.srt`);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(source, target);
    subtitles[language] = `/${CAMPAIGNS_DIR}/${campaignId}/films/${language}/${slot}.srt`;
  }
  return Object.keys(subtitles).length > 0 ? subtitles : undefined;
}

/** The mission slot a campaign map's listing places it in. */
function missionOf(map: ConvertedMap): number | undefined {
  return map.documents.meta.listing.campaignMission?.mission;
}

/** A stage's title is its map's name in the campaign's languages. */
function stageTitle(map: ConvertedMap, languages: readonly MapTextLanguage[]): LocalizedText {
  return Object.fromEntries(
    languages.flatMap((language) => {
      const name = map.index.name?.[language]?.trim();
      return name ? [[language, name]] : [];
    }),
  );
}

/**
 * The campaign's text languages: the pack's, then each overlay language every one of its maps took an
 * overlay in; a shipped language's overlays are redundant, never applied. A language only some maps
 * carry is left out with a warning, since a campaign plays in one language throughout.
 */
function campaignLanguages(campaign: CampaignSource, maps: readonly ConvertedMap[]): MapTextLanguage[] {
  const languages: MapTextLanguage[] = [...campaign.languages];
  for (const lang of OVERLAY_LANGUAGES) {
    const covered = maps.filter((map) =>
      map.overlays.some((outcome) => outcome.lang === lang && outcome.status === 'applied'),
    ).length;
    if (covered === maps.length) languages.push(lang);
    else if (covered > 0)
      reportNote(
        `campaign ${campaign.id}: ${lang} overlays cover ${covered} of ${maps.length} maps, ` +
          `so ${lang} is left out of its languages`,
      );
  }
  return languages;
}

/** The pack's title, with each overlay language's campaign overlay where the pack has no title in it. */
function campaignTitle(roots: SourceRoots, campaign: CampaignSource): LocalizedText {
  const title: LocalizedText = { ...campaign.title };
  for (const [lang, overlays] of roots.overlays?.campaigns ?? []) {
    const overlay = overlays.get(campaign.id);
    if (overlay === undefined) continue;
    if (isSourceLanguage(lang)) {
      reportNote(
        `campaign ${campaign.id}: refused ${lang} title overlay: source-language text belongs in corrections`,
      );
      continue;
    }
    if (title[lang] !== undefined) {
      reportNote(`campaign ${campaign.id}: skipped ${lang} title overlay: the pack ships the title`);
      continue;
    }
    title[lang] = overlay.title;
  }
  return title;
}

/** Whether a stage of `campaign` shows `map` on the campaign screen. */
export function isCampaignStage(campaign: CampaignSource, map: ConvertedMap): boolean {
  const mission = missionOf(map);
  return campaign.stages.some((stage) => stage.missionId === mission);
}

/**
 * The index entry of `campaign`, publishing its pictures and films into `campaigns/<id>/`. Its text
 * languages are read over all its maps, its sub-maps' included; a map `joined` names became a
 * sub-map of another and leaves its list of maps.
 */
async function campaignEntry(
  roots: SourceRoots,
  packRoot: string,
  outDir: string,
  { source: campaign, maps }: ConvertedCampaign,
  joined: ReadonlyMap<string, SubMapPlace>,
): Promise<Campaign> {
  const asset = (file: string): Promise<string> => publish(packRoot, outDir, campaign.id, file);
  const film = async (source: CampaignFilmSource, slot: string) => {
    const subtitles = await publishSubtitles(outDir, campaign.id, slot);
    return {
      url: await asset(source.video),
      audio: await asset(source.audio),
      width: source.width,
      height: source.height,
      ...(subtitles === undefined ? {} : { subtitles }),
    };
  };

  const languages = campaignLanguages(campaign, maps);
  const stages: Campaign['stages'][number][] = [];
  for (const stage of campaign.stages) {
    const map = maps.find((candidate) => missionOf(candidate) === stage.missionId);
    if (map === undefined) throw new Error(`${campaign.id}: no map for mission ${stage.missionId}`);
    const { route } = stage;
    stages.push({
      mapId: map.id,
      title: stageTitle(map, languages),
      x: stage.x,
      y: stage.y,
      ...(route === undefined
        ? {}
        : {
            route: {
              url: await asset(route.file),
              x: route.x,
              y: route.y,
              width: route.width,
              height: route.height,
            },
          }),
    });
  }
  const logo: Partial<Record<MapTextLanguage, string>> = {};
  const movies: Campaign['movies'] = {};
  // The pack ships presentation and films only in the languages its maps carry.
  for (const language of PACK_LANGUAGES) {
    const file = campaign.logo?.[language];
    if (file !== undefined) logo[language] = await asset(file);
    const films = campaign.movies[language];
    if (films === undefined) continue;
    movies[language] = {
      ...(films.intro === undefined ? {} : { intro: await film(films.intro, 'intro') }),
      videos: await Promise.all(
        films.videos.map(async (video) => ({
          ...(await film(video, `seq_${String(video.sequence).padStart(4, '0')}`)),
          sequence: video.sequence,
        })),
      ),
    };
  }
  return {
    id: campaign.id,
    campaignId: campaign.campaignId,
    order: campaign.order,
    title: campaignTitle(roots, campaign),
    languages,
    maps: maps
      .filter((map) => !joined.has(map.id))
      .map((map) => {
        const missionId = missionOf(map);
        if (missionId === undefined) throw new Error(`${map.id}: no mission slot`);
        return { id: map.id, missionId };
      }),
    stages,
    background: await asset(campaign.background),
    ...(Object.keys(logo).length === 0 ? {} : { logo }),
    movies,
  };
}

/**
 * Converts the maps of the pack's campaigns, each campaign's in its source order. A campaign map
 * whose id a base map already uses, or whose `map.cif` names another campaign, fails the run.
 */
export async function convertCampaignMaps(
  roots: SourceRoots,
  packRoot: string,
  campaigns: readonly CampaignSource[],
  baseMapIds: ReadonlySet<string>,
  tables: ConversionTables,
  synthesizeMinimap?: (terrain: MapDatTerrainFile) => Promise<Uint8Array | undefined>,
): Promise<ConvertedCampaign[]> {
  const converted: ConvertedCampaign[] = [];
  for (const campaign of campaigns) {
    const maps: ConvertedMap[] = [];
    for (const map of campaign.maps) {
      const id = campaignMapId(campaign.id, map.id);
      if (baseMapIds.has(id)) throw new Error(`campaign map ${id} collides with a base map`);
      maps.push(await convertCampaignMap(roots, packRoot, campaign, map, tables, synthesizeMinimap));
    }
    converted.push({ source: campaign, maps });
  }
  return converted;
}

/** The campaigns the pack carries in the campaign format, with the rows of the shipped maps they name. */
export interface MadeCampaigns {
  readonly campaigns: PackCampaigns;
  readonly maps: readonly MapsIndexEntry[];
}

/**
 * Publishes the campaigns' pictures and films into `campaigns/<id>/` and returns the index the
 * campaign screen reads, the original games' campaigns first; a map `joined` names became a sub-map and
 * is listed in none. This stage is the only writer under `campaigns/`.
 */
export async function writeCampaignIndex(
  roots: SourceRoots,
  packRoot: string,
  outDir: string,
  campaigns: readonly ConvertedCampaign[],
  joined: ReadonlyMap<string, SubMapPlace>,
  made?: MadeCampaigns,
): Promise<CampaignIndex> {
  await rm(join(outDir, CAMPAIGNS_DIR), { recursive: true, force: true });
  const entries: Campaign[] = [];
  for (const campaign of campaigns)
    entries.push(await campaignEntry(roots, packRoot, outDir, campaign, joined));
  const others =
    made && (await writePackCampaigns(outDir, CAMPAIGNS_DIR, made.campaigns, entries, made.maps));
  return CampaignIndex.parse({
    version: CAMPAIGN_INDEX_VERSION,
    ...(others?.frame === undefined ? {} : { frame: others.frame }),
    campaigns: [...entries, ...(others?.campaigns ?? [])],
  });
}
