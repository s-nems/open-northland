import { z } from 'zod';

// The meta fields a map folder's own file also sets: the format owns their bounds, so the file and
// the meta document it feeds refuse the same values.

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
