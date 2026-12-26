import { z } from 'zod';

// The meta fields a map folder's own file also sets: the file and the map format's meta document it
// feeds read the same bounds, so both refuse the same values.

/** The longest author name the format holds, in characters. */
export const MAX_AUTHOR_CHARS = 64;
/** The most a room preset may multiply a setting by. */
export const MAX_ROOM_FACTOR = 10;

/** The room settings a lobby starts at when the map is chosen, each a wish the lobby takes the
 *  nearest of its own offers for; the host may still change them. */
export const RoomDefaults = z.strictObject({
  /** What the map-placed ore starts with, times its authored amount. */
  oreYield: z.number().int().min(1).max(MAX_ROOM_FACTOR).optional(),
});
export type RoomDefaults = z.infer<typeof RoomDefaults>;

/** The words each label of a map holds one of, the labels in the order a map list shows them. */
export const MAP_TRAIT_VALUES = {
  /** What the map is mainly about. */
  style: ['story', 'military', 'economic', 'coop', 'survival', 'race', 'speedrun'],
  difficulty: ['easy', 'medium', 'hard', 'extreme'],
  length: ['short', 'medium', 'long'],
  /** How much iron and gold a player of the map can count on. */
  resources: ['low', 'medium', 'high'],
  /** `islands` when water parts the players from each other or from their main goal, so ships are
   *  needed. */
  terrain: ['land', 'islands'],
  /** The nation the map suggests to its player, who may pick another. The words are the label's own
   *  and join no tribe of the content. */
  nation: ['viking', 'frank', 'byzantine', 'saracen', 'egypt', 'several'],
} as const;
export type MapTraitLabel = keyof typeof MAP_TRAIT_VALUES;

/** The years a map may say it was made in: the first map tools of the series are from 2002, and the
 *  upper bound only keeps a typing error out. */
const MAP_YEARS = { min: 2000, max: 2100 } as const;

/** What a map is like, as its author or the data pack labels it. The map lists show and filter by it;
 *  no rule of the game reads it. An absent label is unknown. */
export const MapTraits = z.strictObject({
  style: z.enum(MAP_TRAIT_VALUES.style).optional(),
  difficulty: z.enum(MAP_TRAIT_VALUES.difficulty).optional(),
  length: z.enum(MAP_TRAIT_VALUES.length).optional(),
  resources: z.enum(MAP_TRAIT_VALUES.resources).optional(),
  terrain: z.enum(MAP_TRAIT_VALUES.terrain).optional(),
  nation: z.enum(MAP_TRAIT_VALUES.nation).optional(),
  /** The year the map was made. */
  year: z.number().int().min(MAP_YEARS.min).max(MAP_YEARS.max).optional(),
});
export type MapTraits = z.infer<typeof MapTraits>;
