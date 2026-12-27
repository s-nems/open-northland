import { z } from 'zod';
import { MapAuthor, OriginalGame } from '../../map-folder/additions.js';
import { MapTraits, RoomDefaults } from '../../map-folder/meta-fields.js';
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

/** The original's music a map may name: each `DM_MUSIC_TYPE_*` piece with segments of its own, by its
 *  define's tail in camelCase. The other codes (no music, the culture mission, the jingles) play what a
 *  map naming none plays, its player's nation's music. */
export const ORIGINAL_MUSIC_NAMES = [
  'cultureViking',
  'cultureFranken',
  'cultureByzanz',
  'cultureArabs',
  'attackViking',
  'attackFranken',
  'attackByzanz',
  'attackArabs',
  'missionViking1',
  'missionFranken1',
  'missionFranken2',
  'missionByzanz1',
  'missionByzanz2',
  'missionByzanz3',
  'missionByzanz4',
  'missionArabs1',
  'missionArabs2',
  'missionArabs3',
  'missionMidgard1',
  'missionMidgard2',
  'addonMissionArabs1',
  'addonMissionArabs2',
  'addonMissionFranken1',
  'addonMissionFranken2',
  'addonMissionFranken3',
  'addonMissionNordland',
  'addonMissionUnderworld',
  'addonMissionAsgard',
] as const;
export type OriginalMapMusic = (typeof ORIGINAL_MUSIC_NAMES)[number];

/** Music of our own that the game ships beside the original's, which a map or a rule names as it names
 *  one of the original's pieces; no original map names it. */
export const OWN_MUSIC_NAMES = ['colossalBossBattle'] as const;
export type OwnMapMusic = (typeof OWN_MUSIC_NAMES)[number];

/** The music a map may name. Part of the map format. */
export const MAP_MUSIC_NAMES = [...ORIGINAL_MUSIC_NAMES, ...OWN_MUSIC_NAMES] as const;
export const MapMusic = z.enum(MAP_MUSIC_NAMES);
export type MapMusic = z.infer<typeof MapMusic>;

/** Each of the original's map music's `DM_MUSIC_TYPE_*` code (`logicdefines.inc`), which an original
 *  map's `[misc_music]` names it by. */
export const MAP_MUSIC_CODES: Readonly<Record<OriginalMapMusic, number>> = {
  cultureViking: 2,
  cultureFranken: 3,
  cultureByzanz: 4,
  cultureArabs: 5,
  attackViking: 6,
  attackFranken: 7,
  attackByzanz: 8,
  attackArabs: 9,
  missionViking1: 10,
  missionFranken1: 11,
  missionFranken2: 12,
  missionByzanz1: 13,
  missionByzanz2: 14,
  missionByzanz3: 15,
  missionByzanz4: 16,
  missionArabs1: 17,
  missionArabs2: 18,
  missionArabs3: 19,
  missionMidgard1: 20,
  missionMidgard2: 21,
  addonMissionArabs1: 31,
  addonMissionArabs2: 32,
  addonMissionFranken1: 33,
  addonMissionFranken2: 34,
  addonMissionFranken3: 35,
  addonMissionNordland: 36,
  addonMissionUnderworld: 37,
  addonMissionAsgard: 38,
};

/** A map that is another map played by other rules (`opennorthland.json`): the id that map's folder
 *  converts to, and this mode's name and one-line description. Without `of`, the base map's own rules
 *  named among its modes. */
const MapMode = z.strictObject({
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
  traits: MapTraits.optional(),
});
export type MapMeta = z.infer<typeof MapMeta>;
