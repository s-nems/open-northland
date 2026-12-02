import { z } from 'zod';
import { MapAuthor, OriginalGame } from '../../map-modules/additions.js';
import { RoomDefaults } from '../../map-modules/meta-fields.js';
import { MapProvenance } from './provenance.js';
import { MapText } from './strings.js';

/** `CLEAN_MAP_TYPE_*` codes of a `[misc_maptype]` `maptype` line (`logicdefines.inc`). */
export const MAP_TYPE = {
  SINGLE_PLAYER_CAMPAIGN: 1,
  SINGLE_PLAYER_FREE: 2,
  SINGLE_PLAYER_DEMO: 3,
  MULTI_PLAYER_FREE: 4,
  USER_SINGLE_PLAYER_FREE: 5,
  USER_MULTI_PLAYER_FREE: 6,
} as const;
/** Whether a map's `maptype` codes name it a multiplayer map, shipped or user-made. */
export function isMultiplayerMapType(types: readonly number[]): boolean {
  return types.includes(MAP_TYPE.MULTI_PLAYER_FREE) || types.includes(MAP_TYPE.USER_MULTI_PLAYER_FREE);
}

/** `CLEAN_MAP_TYPE_MAXIMUM`: the first code a `maptype` line may not carry. */
export const MAP_TYPE_LIMIT = 7;

/** `DM_MUSIC_TYPE_MAXIMUM`: the first music code a map may not carry. */
export const MUSIC_TYPE_LIMIT = 39;

/** A map that is another map played by other rules (`opennorthland.json`): the id that map's folder
 *  converts to, and this mode's name and one-line description. Without `of`, the base map's own rules
 *  named among its modes. */
export const MapMode = z.strictObject({
  of: z.string().min(1).optional(),
  name: MapText,
  detail: MapText.optional(),
});
export type MapMode = z.infer<typeof MapMode>;

/** What a converter reads off an original map folder for the menu: its name, description, music and
 *  listing, and where the folder came from. The listing row takes these fields; the map's served meta
 *  is the format's meta document. */
export const MapMeta = z.object({
  provenance: MapProvenance.optional(),
  campaign: z.object({ campaignId: z.number().int(), missionId: z.number().int() }).optional(),
  name: MapText.optional(),
  description: MapText.optional(),
  /** `DM_MUSIC_TYPE_*` (0-38). */
  musicType: z.number().int().optional(),
  /** The distinct `maptype` codes in file order; absent when the header declares no valid one. */
  mapTypes: z
    .array(
      z
        .number()
        .int()
        .min(1)
        .max(MAP_TYPE_LIMIT - 1),
    )
    .optional(),
  /** `[misc_maptype]` `mapmultiplayeronly`: a multiplayer map kept out of the single-player list. */
  multiplayerOnly: z.boolean().optional(),
  mode: MapMode.optional(),
  /** The original game the map ships with (`opennorthland.json`). */
  game: OriginalGame.optional(),
  /** Who made the map (`opennorthland.json`). */
  author: MapAuthor.optional(),
  /** The room settings a lobby starts at when the map is chosen. */
  roomDefaults: RoomDefaults.optional(),
});
export type MapMeta = z.infer<typeof MapMeta>;
