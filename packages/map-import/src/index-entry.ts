import {
  type AssetId,
  isLanguage,
  type MapOption,
  type MapProvenance,
  type MapScriptRows,
  type MapsIndexEntry,
  type MapsIndexPeople,
  type MapsIndexPeopleIcon,
  type MapText,
  mapLobbySlots,
  mapSeatRelations,
} from '@open-northland/data';
import {
  type DecodedTerrain,
  filmIds,
  LISTING_TYPE_CODES,
  type LoweringRows,
  listedForMultiplayer,
  lowerScript,
  mapRulesFingerprint,
  mapVersion,
  recordingIds,
  type ScriptDocument,
  ScriptNotLowered,
  type SubMapRules,
  type TextId,
  withCustomItemRows,
} from '@open-northland/map-format';
import { narratedLanguages } from './briefing.js';
import type { ConvertedDocuments } from './documents.js';

/** What a `maps-index.json` row reads beside the map's rules fingerprint. */
export interface MapsIndexRowSource {
  /** Where the map's files came from. */
  readonly provenance: MapProvenance;
  readonly script: ScriptDocument;
  readonly documents: ConvertedDocuments;
  /** The content rows the script's names lower through, as the game's lobby lowers them. */
  readonly content: LoweringRows;
  /** Whether the rasterized minimap `maps/<id>.map.png` exists. */
  readonly minimap: boolean;
}

/** What a `maps-index.json` row is built from: a map's documents, and what only its converter knows. */
export interface MapsIndexSource extends MapsIndexRowSource {
  readonly terrain: DecodedTerrain;
  /** Its sub-maps' rules, in `meta.subMaps` order. */
  readonly subMaps: readonly SubMapRules[];
}

/**
 * One map's `maps-index.json` row, the menu's view of it without loading the map: its seats as the
 * game's lobby reads them off the lowered script, the rest off the meta and briefing documents.
 * Throws `ScriptNotLowered` for a script the content cannot lower.
 */
export function mapsIndexEntry(map: MapsIndexSource): MapsIndexEntry {
  const { items, peoples, balance } = map.documents.meta;
  return mapsIndexRow(
    map,
    mapRulesFingerprint({ terrain: map.terrain, script: map.script, items, peoples, balance }, map.subMaps),
  );
}

/** {@link mapsIndexEntry} for a holder that already knows the map's rules fingerprint, which costs a
 *  pass over the terrain. */
function mapsIndexRow(map: MapsIndexRowSource, fingerprint: string): MapsIndexEntry {
  const { texts, meta } = map.documents;
  const { script } = lowerScript(map.script, withCustomItemRows(map.content, meta.items), {
    texts: texts.texts,
    subMaps: meta.subMaps.map((subMap) => subMap.id),
    recordings: recordingIds(meta.assets),
    films: filmIds(meta.assets),
    multiplayer: listedForMultiplayer(meta.listing.types),
  });
  return listedMap(map, fingerprint, script);
}

/** The row of a map whose script the content does not lower, a draft: it lists no seat, so the menu
 *  shows the map and no lobby seats it. */
function draftMapsIndexRow(map: MapsIndexRowSource, fingerprint: string): MapsIndexEntry {
  return listedMap(map, fingerprint, null);
}

/**
 * The row of a player's own map as the game lists it; a draft's when the content cannot lower its
 * script. It is one map with its own sub-maps, not a joined one. `picture`, the asset of its terrain
 * preview, stands where a shipped map has its minimap, for a map without a picture of its own.
 */
export function ownMapsIndexRow(
  map: Pick<MapsIndexRowSource, 'script' | 'documents' | 'content'>,
  fingerprint: string,
  picture?: AssetId,
): MapsIndexEntry {
  const source: MapsIndexRowSource = {
    ...map,
    provenance: { kind: 'user', folder: map.documents.meta.header.map },
    minimap: false,
  };
  const row = (): MapsIndexEntry => {
    try {
      return mapsIndexRow(source, fingerprint);
    } catch (error) {
      if (!(error instanceof ScriptNotLowered)) throw error;
      return draftMapsIndexRow(source, fingerprint);
    }
  };
  return picture === undefined ? row() : { ...row(), picture };
}

/** The custom peoples of `meta` as the lobby lists them, with each icon resolved to a content
 *  people's type id or the map's picture. */
function listedPeoples(
  meta: MapsIndexRowSource['documents']['meta'],
  content: LoweringRows,
): MapsIndexPeople[] {
  return (meta.peoples ?? []).map((people) => {
    const icon = listedPeopleIcon(people, meta, content);
    return {
      typeId: people.typeId,
      name: people.name,
      ...(icon === undefined ? {} : { icon }),
    };
  });
}

function listedPeopleIcon(
  people: NonNullable<MapsIndexRowSource['documents']['meta']['peoples']>[number],
  meta: MapsIndexRowSource['documents']['meta'],
  content: LoweringRows,
): MapsIndexPeopleIcon | undefined {
  const icon = people.icon;
  if (icon?.kind === 'picture') {
    const asset = meta.assets.find((each) => each.id === icon.asset);
    if (asset === undefined) return undefined;
    return {
      kind: 'picture',
      asset: asset.id,
      ...(asset.type === 'image/webp' ? { type: asset.type } : {}),
    };
  }
  const slug = people.icon?.kind === 'people' ? people.icon.tribe : people.base;
  const row =
    content.tribes?.find((tribe) => tribe.id === slug && tribe.kind === 'civilization') ??
    content.tribes?.find((tribe) => tribe.id === slug);
  return row?.typeId === undefined ? undefined : { kind: 'tribe', typeId: row.typeId };
}

/** `text` in the languages the game serves: a map may carry others, which no listing row holds. */
function servedText(text: Readonly<Record<string, string | undefined>>): MapText {
  const served: Record<string, string> = {};
  for (const [language, value] of Object.entries(text))
    if (isLanguage(language) && value !== undefined) served[language] = value;
  return served;
}

/** The choices the main script gives the player, its texts in the languages the game serves: the shared
 *  counters' first, the order they lower in. */
function mapOptions({ script, documents }: MapsIndexRowSource): MapOption[] {
  const shown = (id: TextId): MapText => servedText(documents.texts.texts[id] ?? {});
  return [...(script.sharedCounters ?? []), ...(script.counters ?? [])].flatMap(({ id, start, option }) => {
    if (option === undefined) return [];
    const choices = option.choices.map(({ value, title }) => ({ value, title: shown(title) }));
    const initial = choices.find(({ value }) => value === start) ?? choices[0];
    return initial === undefined
      ? []
      : [{ counter: id, initial: initial.value, title: shown(option.title), choices }];
  });
}

/** The row of `map`, its seats read off `script`; none for a null one. */
function listedMap(
  map: MapsIndexRowSource,
  fingerprint: string,
  script: MapScriptRows | null,
): MapsIndexEntry {
  const { meta, briefing } = map.documents;
  const { types, campaignMission: campaign, multiplayerOnly, mode, roomDefaults } = meta.listing;
  const players = script === null ? [] : mapLobbySlots(script);
  const relations = script === null ? [] : mapSeatRelations(script);
  const narration = narratedLanguages(briefing);
  const options = script === null ? [] : mapOptions(map);
  const peoples = listedPeoples(meta, map.content);
  const version = mapVersion(meta);
  const pictureType = meta.assets.find((asset) => asset.id === meta.picture)?.type;
  return {
    id: meta.header.map,
    fingerprint,
    provenance: map.provenance,
    ...(campaign === undefined
      ? {}
      : { campaign: { campaignId: campaign.campaign, missionId: campaign.mission } }),
    name: servedText(meta.title),
    ...(meta.description === undefined ? {} : { description: servedText(meta.description) }),
    ...(meta.picture === undefined ? {} : { picture: meta.picture }),
    ...(pictureType === 'image/webp' ? { pictureType } : {}),
    minimap: map.minimap,
    ...(narration.length > 0 ? { narration } : {}),
    ...(players.length > 0 ? { players } : {}),
    ...(relations.length > 0 ? { relations } : {}),
    ...(script?.multiplayer?.fixedColors === true ? { fixedColors: true } : {}),
    ...(types.length > 0 ? { mapTypes: types.map((type) => LISTING_TYPE_CODES[type]) } : {}),
    ...(multiplayerOnly === true ? { multiplayerOnly: true } : {}),
    ...(mode === undefined
      ? {}
      : {
          mode: {
            ...(mode.of === undefined ? {} : { of: mode.of }),
            name: servedText(mode.title),
            ...(mode.description === undefined ? {} : { detail: servedText(mode.description) }),
          },
        }),
    ...(meta.origin.kind === 'original' && meta.origin.game !== undefined ? { game: meta.origin.game } : {}),
    ...(meta.author === undefined ? {} : { author: meta.author.name }),
    ...(version === undefined ? {} : { version }),
    ...(roomDefaults === undefined ? {} : { roomDefaults }),
    ...(options.length === 0 ? {} : { options }),
    ...(peoples.length === 0 ? {} : { peoples }),
  };
}
