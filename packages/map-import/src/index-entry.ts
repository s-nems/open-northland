import {
  type MapProvenance,
  type MapsIndexEntry,
  mapLobbySlots,
  mapSeatRelations,
} from '@open-northland/data';
import {
  type DecodedTerrain,
  LISTING_TYPE_CODES,
  type LoweringRows,
  lowerScript,
  mapRulesFingerprint,
  type ScriptDocument,
  type SubMapRules,
} from '@open-northland/data/map-format';
import { narratedLanguages } from './briefing.js';
import type { ConvertedDocuments } from './documents.js';

/** What a `maps-index.json` row is built from: a map's documents, and what only its converter knows. */
export interface MapsIndexSource {
  /** Where the map's files came from. */
  readonly provenance: MapProvenance;
  readonly terrain: DecodedTerrain;
  readonly script: ScriptDocument;
  readonly documents: ConvertedDocuments;
  /** Its sub-maps' rules, in `meta.subMaps` order. */
  readonly subMaps: readonly SubMapRules[];
  /** The content rows the script's names lower through, as the game's lobby lowers them. */
  readonly content: LoweringRows;
  /** Whether the rasterized minimap `maps/<id>.map.png` exists. */
  readonly minimap: boolean;
}

/**
 * One map's `maps-index.json` row, the menu's view of it without loading the map: its seats as the
 * game's lobby reads them off the lowered script, the rest off the meta and briefing documents.
 * Throws `ScriptNotLowered` for a script the content cannot lower.
 */
export function mapsIndexEntry(map: MapsIndexSource): MapsIndexEntry {
  const { meta, strings, briefing } = map.documents;
  const { types, campaign, multiplayerOnly, mode, roomDefaults } = meta.listing;
  const { script } = lowerScript(map.script, map.content, {
    texts: strings.texts,
    subMaps: meta.subMaps.map((subMap) => subMap.id),
  });
  const players = mapLobbySlots(script);
  const relations = mapSeatRelations(script);
  const narration = narratedLanguages(briefing);
  return {
    id: meta.identity.id,
    fingerprint: mapRulesFingerprint({ terrain: map.terrain, script: map.script }, map.subMaps),
    provenance: map.provenance,
    ...(campaign === undefined
      ? {}
      : { campaign: { campaignId: campaign.campaign, missionId: campaign.mission } }),
    name: meta.title,
    ...(meta.description === undefined ? {} : { description: meta.description }),
    ...(meta.picture === undefined ? {} : { picture: meta.picture }),
    minimap: map.minimap,
    ...(narration.length > 0 ? { narration } : {}),
    ...(players.length > 0 ? { players } : {}),
    ...(relations.length > 0 ? { relations } : {}),
    ...(script.multiplayer?.fixedColors === true ? { fixedColors: true } : {}),
    ...(types.length > 0 ? { mapTypes: types.map((type) => LISTING_TYPE_CODES[type]) } : {}),
    ...(multiplayerOnly === true ? { multiplayerOnly: true } : {}),
    ...(mode === undefined ? {} : { mode }),
    ...(roomDefaults === undefined ? {} : { roomDefaults }),
  };
}
