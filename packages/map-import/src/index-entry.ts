import {
  type Language,
  type MapMeta,
  type MapScript,
  type MapsIndexEntry,
  mapLobbySlots,
  mapSeatRelations,
} from '@open-northland/data';
import type { AssetId } from '@open-northland/data/map-format';

/** What a `maps-index.json` row is built from. */
export interface MapsIndexSource {
  readonly id: string;
  /** The `mapDocumentsFingerprint` of the terrain and script documents as served. */
  readonly fingerprint: string;
  readonly meta: MapMeta;
  readonly script?: MapScript;
  /** The menu picture's asset. */
  readonly picture: AssetId | undefined;
  /** Whether the rasterized minimap `maps/<id>.map.png` exists. */
  readonly minimap: boolean;
  /** The languages the briefing's recordings speak. */
  readonly narration: readonly Language[];
}

/** One map's `maps-index.json` row, the menu's view of it without loading the map. */
export function mapsIndexEntry(map: MapsIndexSource): MapsIndexEntry {
  const {
    provenance,
    campaign,
    name,
    description,
    mapTypes,
    multiplayerOnly,
    mode,
    game,
    author,
    roomDefaults,
  } = map.meta;
  const players = map.script === undefined ? [] : mapLobbySlots(map.script);
  const relations = map.script === undefined ? [] : mapSeatRelations(map.script);
  return {
    id: map.id,
    fingerprint: map.fingerprint,
    ...(provenance === undefined ? {} : { provenance }),
    ...(campaign === undefined ? {} : { campaign }),
    ...(name === undefined ? {} : { name }),
    ...(description === undefined ? {} : { description }),
    ...(map.picture === undefined ? {} : { picture: map.picture }),
    minimap: map.minimap,
    ...(map.narration.length > 0 ? { narration: [...map.narration] } : {}),
    ...(players.length > 0 ? { players } : {}),
    ...(relations.length > 0 ? { relations } : {}),
    ...(map.script?.multiplayer?.fixedColors === true ? { fixedColors: true } : {}),
    ...(mapTypes === undefined ? {} : { mapTypes }),
    ...(multiplayerOnly === true ? { multiplayerOnly: true } : {}),
    ...(mode === undefined ? {} : { mode }),
    ...(game === undefined ? {} : { game }),
    ...(author === undefined ? {} : { author }),
    ...(roomDefaults === undefined ? {} : { roomDefaults }),
  };
}
