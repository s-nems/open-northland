import { z } from 'zod';
import { instant, type Validated, validated } from '../news/validated.js';

/** What ranked games are played under: written by the server's operator, read by relays and games. */

const MAX_MAPS = 64;
const MAX_NATIONS = 32;
const MAX_VETO_SECONDS = 600;
const MAX_SPEED = 8;
const MAX_SPEEDS = 8;
const KIB = 1024;
export const RANKED_SETTINGS_MAX_BYTES = 64 * KIB;
/** The lobby peaces a match can have, in minutes of match time: the session's own `PEACE_MINUTES`. */
export const RANKED_PEACE_MINUTES = [30, 45, 60, 75, 90, 120, 180] as const;
/** What the server may announce outside the game. */
const RANKED_NOTICES = ['waiting', 'started', 'ended', 'leader', 'season'] as const;
export type RankedNotice = (typeof RANKED_NOTICES)[number];

const peaceMinutes = z.literal(RANKED_PEACE_MINUTES);
const seat = z.number().int().min(0);
const speed = z.number().positive().max(MAX_SPEED);

const poolMapShape = {
  map: z.string().regex(/^[a-z0-9_-]{1,128}$/i),
  /** The seats that may meet on the map, a pair for each way two players start opposite each other. */
  pairs: z.array(z.tuple([seat, seat])).min(1),
  /** In place of the general one. */
  peaceMinutes: peaceMinutes.optional(),
};

const settingsShape = {
  /** From this moment on no new match starts; null while no end is planned. */
  closesAt: instant.nullable(),
  /** How many maps each player may strike before one is drawn. */
  vetoes: z.number().int().min(0),
  vetoSeconds: z.number().int().min(1).max(MAX_VETO_SECONDS),
  peaceMinutes,
  /** What a room's creator may choose from; the first is where a new room starts. */
  speeds: z.tuple([speed], speed),
  /** The nations a player may choose from, by tribe number. */
  nations: z.array(z.number().int().positive()).min(1).max(MAX_NATIONS),
};

export const RankedSettings = z.object({
  ...settingsShape,
  pool: z.array(z.object(poolMapShape)).min(1),
});
export type RankedSettings = z.infer<typeof RankedSettings>;

const distinct = (values: readonly (string | number)[]): boolean => new Set(values).size === values.length;

/** The operator's file: it refuses unknown keys, so a typo fails instead of doing nothing. */
const RankedSettingsFile = z
  .strictObject({
    /** False takes no new match. */
    accepting: z.boolean(),
    ...settingsShape,
    pool: z.array(z.strictObject(poolMapShape)).min(1).max(MAX_MAPS),
    notices: z.array(z.enum(RANKED_NOTICES)),
  })
  .refine(({ vetoes, pool }) => 2 * vetoes < pool.length, {
    path: ['vetoes'],
    message: 'both players together could strike every map of the pool',
  })
  .refine(({ pool }) => distinct(pool.map(({ map }) => map)), {
    path: ['pool'],
    message: 'a map is named twice',
  })
  .refine(({ nations }) => distinct(nations), { path: ['nations'], message: 'a nation is named twice' })
  .refine(({ speeds }) => distinct(speeds), { path: ['speeds'], message: 'a speed is named twice' })
  .refine(({ speeds }) => speeds.length <= MAX_SPEEDS, {
    path: ['speeds'],
    message: `more than ${MAX_SPEEDS} speeds`,
  })
  .refine(({ pool }) => pool.every(({ pairs }) => pairs.every(([a, b]) => a !== b)), {
    path: ['pool'],
    message: 'a pair names one seat twice',
  });
export type RankedSettingsFile = z.infer<typeof RankedSettingsFile>;

export function validateRankedSettings(raw: unknown): Validated<RankedSettingsFile> {
  return validated(RankedSettingsFile, raw);
}
