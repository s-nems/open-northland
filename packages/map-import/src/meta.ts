import {
  LANGUAGES,
  MAP_TEXT_LANGUAGES,
  MAP_TYPE,
  type MapMeta,
  type MapMultiplayerGoal,
  type MapProvenance,
  type MapScript,
  type MapText,
  type MapTextLanguage,
  MUSIC_TYPE_LIMIT,
} from '@open-northland/data';
import {
  type Asset,
  type AssetId,
  CampaignPair,
  type ListingType,
  MAP_FORMAT_VERSION,
  MAX_DESCRIPTION_CHARS,
  MAX_TITLE_CHARS,
  MapId,
  type MetaDocument,
  type StringsDocument,
  textLanguages,
} from '@open-northland/data/map-format';
import type { CifDecodeLimits } from '@open-northland/formats/cif';
import {
  decodeCifStringTable,
  extractMapTypes,
  extractMusicType,
  extractStringTable,
  iniBytesToSections,
  type MapTypeHeader,
  parseIniSections,
  type RuleSection,
} from '@open-northland/formats/ini';
import { DecodeLimitError } from '@open-northland/formats/limit';
import { errorMessage } from './errors.js';
import type { MapFolder } from './folder.js';
import { HEADER_FILES, STRING_TABLE_DIR, STRING_TABLE_FILES } from './layout.js';
import { decodeMapText, mapTextEncoding } from './text.js';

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
  const raw = section?.props.find((p) => p.key === key)?.values[0];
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
      consider(iniBytesToSections(bytes));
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

/** A converted original was made with no release of this game and is converted again at every
 *  content build rather than saved, so its stamps name no release and no instant of its own. */
const CONVERTED_STAMP = { release: 'original', at: '1970-01-01T00:00:00Z' } as const;
/** A converted original is never checked for content names, and no converter is told the digest of
 *  the data pack it converts against, so the pack is named by none. */
const UNCHECKED_PACK = '0'.repeat(64);

/** The menu list each `[misc_maptype]` code puts a map in. */
const LISTING_TYPE_OF_CODE: Readonly<Record<number, ListingType>> = {
  [MAP_TYPE.SINGLE_PLAYER_CAMPAIGN]: 'campaign',
  [MAP_TYPE.SINGLE_PLAYER_FREE]: 'singlePlayer',
  [MAP_TYPE.SINGLE_PLAYER_DEMO]: 'demo',
  [MAP_TYPE.MULTI_PLAYER_FREE]: 'multiplayer',
  [MAP_TYPE.USER_SINGLE_PLAYER_FREE]: 'userSinglePlayer',
  [MAP_TYPE.USER_MULTI_PLAYER_FREE]: 'userMultiplayer',
};

/** What a converted map's meta document is made of. */
export interface MetaSource {
  readonly mapId: string;
  readonly meta: MapMeta;
  readonly provenance: MapProvenance;
  readonly script: MapScript | undefined;
  readonly strings: StringsDocument;
  /** The menu picture. */
  readonly picture: AssetId | undefined;
  readonly assets: readonly Asset[];
}

/**
 * The meta document of a converted original. A title the folder lacks is the map's id, as the menu
 * lists it. A text over the format's caps, a music code past the game's and a mode naming no map id
 * are left out with a warning.
 */
export function liftMeta(source: MetaSource, warn: (message: string) => void): MetaDocument {
  const { mapId, meta, script, strings } = source;
  const language = textLanguages(strings)[0] ?? LANGUAGES[0];
  const title = boundedText(meta.name, MAX_TITLE_CHARS, 'name', warn) ?? { [language]: mapId };
  const description = boundedText(meta.description, MAX_DESCRIPTION_CHARS, 'description', warn);
  const kind = script?.multiplayer === undefined ? 'scenario' : 'skirmish';
  return {
    header: { document: 'meta', format: MAP_FORMAT_VERSION, map: mapId },
    identity: { id: mapId, revision: 1, created: CONVERTED_STAMP, saved: CONVERTED_STAMP },
    title,
    ...(description === undefined ? {} : { description }),
    language,
    kind,
    ending: { choice: kind === 'skirmish' ? skirmishEnding(script?.multiplayerGoals ?? []) : 'ownRules' },
    checkedAgainst: { pack: UNCHECKED_PACK },
    origin: { kind: 'original', folder: source.provenance.folder },
    listing: liftListing(meta, warn),
    ...(source.picture === undefined ? {} : { picture: source.picture }),
    subMaps: [],
    assets: [...source.assets],
    intended: [],
  };
}

/**
 * How a skirmish ends, read off its goal table as the editor would write it: the first goods or
 * inhabitants row names its choice, a row that hands the verdict to the script is the author's own
 * rules, and a table with neither is the game's own last-one-standing rule.
 */
function skirmishEnding(goals: readonly MapMultiplayerGoal[]): MetaDocument['ending']['choice'] {
  for (const goal of goals) {
    if (goal.kind === 'goods') return 'goods';
    if (goal.kind === 'inhabitants') return goal.soldiers ? 'soldiers' : 'inhabitants';
    return 'ownRules';
  }
  return 'eliminate';
}

function liftListing(meta: MapMeta, warn: (message: string) => void): MetaDocument['listing'] {
  const { campaign, mode } = meta;
  const music = meta.musicType;
  const musicFits = music === undefined || (music >= 0 && music < MUSIC_TYPE_LIMIT);
  if (!musicFits) warn(`music ${music} is not one the game plays; the map plays none`);
  const lifted = mode === undefined ? undefined : liftMode(mode, warn);
  const place = campaign === undefined ? undefined : campaignPlace(campaign, warn);
  return {
    types: (meta.mapTypes ?? []).flatMap((code) => LISTING_TYPE_OF_CODE[code] ?? []),
    ...(meta.multiplayerOnly === true ? { multiplayerOnly: true } : {}),
    ...(music === undefined || !musicFits ? {} : { music }),
    ...(place === undefined ? {} : { campaign: place }),
    ...(lifted === undefined ? {} : { mode: lifted }),
    ...(meta.roomDefaults === undefined ? {} : { roomDefaults: meta.roomDefaults }),
  };
}

/** The campaign and mission numbers a listing holds, or none with a warning past their range. */
function campaignPlace(
  campaign: NonNullable<MapMeta['campaign']>,
  warn: (message: string) => void,
): MetaDocument['listing']['campaign'] {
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
  const name = boundedText(mode.name, MAX_TITLE_CHARS, 'mode name', warn);
  const detail = boundedText(mode.detail, MAX_DESCRIPTION_CHARS, 'mode detail', warn);
  if (!MapId.safeParse(mode.of).success || name === undefined) {
    warn(`mode of ${mode.of} names no map or has no name; the map lists as no mode`);
    return undefined;
  }
  return { of: mode.of, name, ...(detail === undefined ? {} : { detail }) };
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
