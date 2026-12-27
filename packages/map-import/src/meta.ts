import {
  type AssetId,
  LANGUAGES,
  MAP_MUSIC_CODES,
  MAP_TEXT_LANGUAGES,
  type MapMeta,
  type MapMusic,
  type MapProvenance,
  type MapText,
  type MapTextLanguage,
  ORIGINAL_MUSIC_NAMES,
} from '@open-northland/data';
import type { CifDecodeLimits } from '@open-northland/formats/cif';
import {
  decodeCifStringTable,
  extractMapTypes,
  extractMusicType,
  extractStringTable,
  type MapTypeHeader,
  parseIniSections,
  type RuleSection,
} from '@open-northland/formats/ini';
import { DecodeLimitError } from '@open-northland/formats/limit';
import {
  type Asset,
  CampaignPair,
  LISTING_TYPE_CODES,
  LISTING_TYPES,
  listedForMultiplayer,
  MAP_FORMAT_VERSION,
  MAX_DESCRIPTION_CHARS,
  MAX_SOURCE_FOLDER_CHARS,
  MAX_TITLE_CHARS,
  MapId,
  type MetaDocument,
  type TextsDocument,
  textLanguages,
} from '@open-northland/map-format';
import { errorMessage } from './errors.js';
import type { MapFolder } from './folder.js';
import { HEADER_FILES, STRING_TABLE_DIR, STRING_TABLE_FILES } from './layout.js';
import { decodeMapText, mapTextEncoding, scriptFileSections } from './text.js';

/** One map folder's string tables, keyed by the language subfolder they were read from. */
export type MapStringTables = Partial<Record<MapTextLanguage, Record<number, string>>>;

/**
 * String-table ids of the map name/description when no header names them. Source basis: observed -
 * most readable `[misc_mapname]` headers say `0`/`1`, and the overriding minority is why the header
 * is consulted first.
 */
const DEFAULT_NAME_STRING_ID = 0;
const DEFAULT_DESCRIPTION_STRING_ID = 1;

/** The resolved map header: name/description string-table ids, the `[misc_music]` code and the
 *  `[misc_maptype]` listing. */
interface MapHeader {
  readonly nameStringId: number;
  readonly descriptionStringId: number;
  readonly musicType?: number;
  readonly mapTypes?: MapTypeHeader;
}

/** Reads one int off a `[misc_mapname]` section prop, or undefined when absent/malformed. */
function sectionInt(sections: readonly RuleSection[], key: string): number | undefined {
  const section = sections.find((s) => s.name === 'misc_mapname');
  const raw = section?.props.find((p) => p.key.toLowerCase() === key)?.values[0];
  if (raw === undefined) return undefined;
  const value = Number.parseInt(raw, 10);
  return Number.isNaN(value) ? undefined : value;
}

/**
 * Resolves the map's `[misc_mapname]` string ids, `[misc_music]` code and `[misc_maptype]` listing.
 * The headers ship in three forms and the readable ones win: the split `misc.inc`, the monolithic
 * `map.ini`, then the encrypted `map.cif`'s sections, passed in already decoded so this module never
 * re-decodes the cif.
 */
function resolveMapHeader(folder: MapFolder, cifSections: readonly RuleSection[] | undefined): MapHeader {
  let nameStringId: number | undefined;
  let descriptionStringId: number | undefined;
  let musicType: number | undefined;
  let mapTypes: MapTypeHeader | undefined;
  const consider = (sections: readonly RuleSection[]): void => {
    nameStringId ??= sectionInt(sections, 'mapnamestringid');
    descriptionStringId ??= sectionInt(sections, 'mapdescriptionstringid');
    musicType ??= extractMusicType(sections);
    mapTypes ??= extractMapTypes(sections);
  };
  for (const file of HEADER_FILES) {
    if (
      nameStringId !== undefined &&
      descriptionStringId !== undefined &&
      musicType !== undefined &&
      mapTypes !== undefined
    )
      break;
    const bytes = folder.read([file]);
    if (bytes === undefined) continue;
    try {
      consider(scriptFileSections(bytes));
    } catch (err) {
      folder.warn(`${file} unreadable: ${errorMessage(err)}`);
    }
  }
  if (cifSections !== undefined) consider(cifSections);
  return {
    nameStringId: nameStringId ?? DEFAULT_NAME_STRING_ID,
    descriptionStringId: descriptionStringId ?? DEFAULT_DESCRIPTION_STRING_ID,
    ...(musicType !== undefined ? { musicType } : {}),
    ...(mapTypes !== undefined ? { mapTypes } : {}),
  };
}

/**
 * Loads every language a map folder ships (`<folder>/text/<lang>/strings.*`) as
 * `{ <stringId>: <text> }`, preferring the readable `strings.ini` over its encrypted `strings.cif`
 * twin. An unreadable or empty table falls through to the next form, then the next language.
 */
export function loadMapStringTables(folder: MapFolder, cifLimits?: CifDecodeLimits): MapStringTables {
  const tables: MapStringTables = {};
  for (const lang of MAP_TEXT_LANGUAGES) {
    for (const form of STRING_TABLE_FILES) {
      const bytes = folder.read([STRING_TABLE_DIR, lang, form]);
      if (bytes === undefined) continue;
      let table: Record<number, string>;
      try {
        // Owned text/rus/strings.ini uses CP1251 (e.g. CD CE C2 C0 DF spells НОВАЯ).
        const encoding = mapTextEncoding(lang);
        table =
          form === 'strings.ini'
            ? extractStringTable(parseIniSections(decodeMapText(bytes, lang)))
            : decodeCifStringTable(bytes, encoding, cifLimits);
      } catch (err) {
        if (err instanceof DecodeLimitError) throw err;
        folder.warn(`text/${lang}/${form} undecodable: ${errorMessage(err)}`);
        continue;
      }
      if (Object.keys(table).length > 0) {
        tables[lang] = table;
        break;
      }
    }
  }
  return tables;
}

/** The table the map's mission texts resolve through: the first language the folder ships, in
 *  {@link MAP_TEXT_LANGUAGES} preference order. */
export function preferredStringTable(tables: MapStringTables): Record<number, string> | undefined {
  for (const lang of MAP_TEXT_LANGUAGES) {
    const table = tables[lang];
    if (table !== undefined) return table;
  }
  return undefined;
}

/** One string id in every shipped language that carries it, so the app picks the reader's language;
 *  undefined when no table has it. */
export function mapTextOf(tables: MapStringTables, stringId: number): MapText | undefined {
  const text: MapText = {};
  for (const lang of MAP_TEXT_LANGUAGES) {
    const value = tables[lang]?.[stringId];
    if (value !== undefined) text[lang] = value;
  }
  return Object.keys(text).length > 0 ? text : undefined;
}

/**
 * Resolves what one map folder's header says for the menu: the `[misc_mapname]` header's ids looked
 * up in the folder's string tables, the `[misc_music]` code and the `[misc_maptype]` listing. Returns
 * undefined when nothing resolves. `cifSections` and `tables` come from the caller so each map
 * decodes its cif and loads its tables once.
 */
export function resolveMapMeta(
  folder: MapFolder,
  cifSections: readonly RuleSection[] | undefined,
  tables: MapStringTables = loadMapStringTables(folder),
): MapMeta | undefined {
  const { nameStringId, descriptionStringId, musicType, mapTypes } = resolveMapHeader(folder, cifSections);
  const name = mapTextOf(tables, nameStringId);
  const description = mapTextOf(tables, descriptionStringId);
  const listing =
    mapTypes !== undefined &&
    (mapTypes.types.length > 0 || mapTypes.multiplayerOnly || mapTypes.campaign !== undefined);
  if (name === undefined && description === undefined && musicType === undefined && !listing)
    return undefined;
  return {
    ...(mapTypes?.campaign === undefined ? {} : { campaign: mapTypes.campaign }),
    ...(name !== undefined ? { name } : {}),
    ...(description !== undefined ? { description } : {}),
    ...(musicType !== undefined ? { musicType } : {}),
    ...(mapTypes === undefined || mapTypes.types.length === 0 ? {} : { mapTypes: [...mapTypes.types] }),
    ...(mapTypes?.multiplayerOnly ? { multiplayerOnly: true } : {}),
  };
}

/** The map music each `[misc_music]` code that has segments of its own names. */
const MAP_MUSIC_OF_CODE: ReadonlyMap<number, MapMusic> = new Map(
  ORIGINAL_MUSIC_NAMES.map((name) => [MAP_MUSIC_CODES[name], name]),
);

/** What a converted map's meta document is made of. */
export interface MetaSource {
  readonly mapId: string;
  readonly meta: MapMeta;
  readonly provenance: MapProvenance;
  readonly texts: TextsDocument;
  /** The menu picture. */
  readonly picture: AssetId | undefined;
  readonly assets: readonly Asset[];
}

/**
 * The meta document of a converted original. A title the folder lacks is the map's id, as the menu
 * lists it. A text over the format's caps, a source folder path past its length, a music code with no
 * piece of map music, a mode naming no map id, `mapmultiplayeronly` without a multiplayer listing and
 * a campaign pair without a campaign listing are left out with a warning.
 */
export function liftMeta(source: MetaSource, warn: (message: string) => void): MetaDocument {
  const { mapId, meta, texts } = source;
  const language = textLanguages(texts)[0] ?? LANGUAGES[0];
  const title = boundedText(meta.name, MAX_TITLE_CHARS, 'name', warn) ?? { [language]: mapId };
  const description = boundedText(meta.description, MAX_DESCRIPTION_CHARS, 'description', warn);
  const { folder } = source.provenance;
  const folderFits = folder.length <= MAX_SOURCE_FOLDER_CHARS;
  if (!folderFits)
    warn(`the source folder path is past ${MAX_SOURCE_FOLDER_CHARS} characters; the map names none`);
  return {
    header: { document: 'meta', format: MAP_FORMAT_VERSION, map: mapId },
    // A converter knows neither when nor with which release the original was made, nor checks its
    // names against a pack, so the meta holds no stamps and no pack.
    identity: { revision: 1 },
    title,
    ...(description === undefined ? {} : { description }),
    ...(meta.author === undefined ? {} : { author: { name: meta.author } }),
    language,
    origin: {
      kind: 'original',
      ...(folderFits ? { folder } : {}),
      ...(meta.game === undefined ? {} : { game: meta.game }),
    },
    listing: liftListing(meta, warn),
    ...(source.picture === undefined ? {} : { picture: source.picture }),
    subMaps: [],
    assets: [...source.assets],
  };
}

function liftListing(meta: MapMeta, warn: (message: string) => void): MetaDocument['listing'] {
  const { campaign, mode } = meta;
  const music = meta.musicType === undefined ? undefined : MAP_MUSIC_OF_CODE.get(meta.musicType);
  if (meta.musicType !== undefined && music === undefined)
    warn(`music ${meta.musicType} is no piece of map music; the map plays its player's nation's music`);
  const lifted = mode === undefined ? undefined : liftMode(mode, warn);
  const types = LISTING_TYPES.filter((type) => meta.mapTypes?.includes(LISTING_TYPE_CODES[type]) === true);
  const multiplayerOnly = meta.multiplayerOnly === true && listedForMultiplayer(types);
  if (meta.multiplayerOnly === true && !multiplayerOnly)
    warn('mapmultiplayeronly on a map no multiplayer list shows is left out');
  const listedInCampaign = types.includes('campaign');
  if (campaign !== undefined && !listedInCampaign)
    warn(
      `campaign ${campaign.campaignId} mission ${campaign.missionId} of a map no campaign lists is left out`,
    );
  const place = campaign === undefined || !listedInCampaign ? undefined : campaignPlace(campaign, warn);
  return {
    types,
    ...(multiplayerOnly ? { multiplayerOnly: true } : {}),
    ...(music === undefined ? {} : { music }),
    ...(place === undefined ? {} : { campaignMission: place }),
    ...(lifted === undefined ? {} : { mode: lifted }),
    ...(meta.roomDefaults === undefined ? {} : { roomDefaults: meta.roomDefaults }),
    ...(meta.traits === undefined ? {} : { traits: meta.traits }),
  };
}

/** The campaign and mission numbers a listing holds, or none with a warning past their range. */
function campaignPlace(
  campaign: NonNullable<MapMeta['campaign']>,
  warn: (message: string) => void,
): MetaDocument['listing']['campaignMission'] {
  const place = CampaignPair.safeParse({ campaign: campaign.campaignId, mission: campaign.missionId });
  if (place.success) return place.data;
  warn(
    `campaign ${campaign.campaignId} mission ${campaign.missionId} is past the numbers a map holds; the map lists without them`,
  );
  return undefined;
}

function liftMode(
  mode: NonNullable<MapMeta['mode']>,
  warn: (message: string) => void,
): MetaDocument['listing']['mode'] {
  const title = boundedText(mode.name, MAX_TITLE_CHARS, 'mode name', warn);
  const description = boundedText(mode.detail, MAX_DESCRIPTION_CHARS, 'mode detail', warn);
  if ((mode.of !== undefined && !MapId.safeParse(mode.of).success) || title === undefined) {
    warn(`mode of ${mode.of ?? 'the map itself'} names no map or has no name; the map lists as no mode`);
    return undefined;
  }
  return {
    ...(mode.of === undefined ? {} : { of: mode.of }),
    title,
    ...(description === undefined ? {} : { description }),
  };
}

/** `text` without its empty translations and those over `maxChars`, or undefined when none is left. */
function boundedText(
  text: MapText | undefined,
  maxChars: number,
  what: string,
  warn: (message: string) => void,
): MapText | undefined {
  const kept: MapText = {};
  for (const lang of MAP_TEXT_LANGUAGES) {
    const value = text?.[lang];
    if (value === undefined || value === '') continue;
    if (value.length > maxChars)
      warn(`${lang} ${what} is longer than ${maxChars} characters; it is left out`);
    else kept[lang] = value;
  }
  return Object.keys(kept).length === 0 ? undefined : kept;
}
