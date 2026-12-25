import { z } from 'zod';
import { ACCOUNT_ID } from '../account/account.js';
import { RankedRelay } from './relays.js';
import { RankedSettings } from './settings.js';

/** What `/v1/ranked/*` answers to everybody. Objects strip unknown keys, and what an older game cannot
 *  name reads as null, since the server deploys apart from the game. Ratings are whole numbers here. */

/** Where every player starts a season. */
export const RANKED_START_RATING = 1500;
/** Rows of one answer; `offset` asks for the next ones. */
export const RANKED_PAGE = 50;

/** Where a player said they play from. */
export const RANKED_REGIONS = ['eu', 'na', 'ap'] as const;
export type RankedRegion = (typeof RANKED_REGIONS)[number];
const region = z.enum(RANKED_REGIONS).nullable().catch(null);

/** `closing` has ended but still waits for the result of a match that began in it; `final` has not, and
 *  its first three carry a badge. */
const RANKED_SEASON_STATES = ['upcoming', 'running', 'closing', 'final'] as const;
export type RankedSeasonState = (typeof RANKED_SEASON_STATES)[number];

export const RankedSeason = z.object({
  id: z.number().int(),
  name: z.string(),
  state: z.enum(RANKED_SEASON_STATES),
  startsAt: z.iso.datetime(),
  /** When the next season starts; null while none is planned. */
  endsAt: z.iso.datetime().nullable(),
});
export type RankedSeason = z.infer<typeof RankedSeason>;

export const RankedPlayer = z.object({
  id: z.string().regex(ACCOUNT_ID),
  /** Null for a deleted account, which the game words itself. */
  name: z.string().nullable(),
  /** Kept from new matches by the operator; what was played stands. */
  banned: z.boolean(),
});
export type RankedPlayer = z.infer<typeof RankedPlayer>;

export const RankedStanding = z.object({
  place: z.number().int().positive(),
  rating: z.number().int(),
  won: z.number().int(),
  lost: z.number().int(),
  lastPlayedAt: z.iso.datetime(),
});
export type RankedStanding = z.infer<typeof RankedStanding>;

/** `review`: the points wait until the match has been run again. `aborted`: a game did not load, so the match
 *  never came about. `voided`: taken back by the operator. Only `settled` matches count, and one a later check put
 *  back into `review`, until the operator decides: that one keeps its winner, weight and ratings. */
export const RANKED_MATCH_STATES = ['running', 'review', 'settled', 'aborted', 'noResult', 'voided'] as const;
export type RankedMatchState = (typeof RANKED_MATCH_STATES)[number];

/** Why a match ended: the map's script, a defeat in the world, what a player did, a stopped relay or the
 *  operator's word. */
export const RANKED_ENDINGS = ['map', 'defeat', 'resigned', 'left', 'absent', 'server', 'operator'] as const;
export type RankedEnding = (typeof RANKED_ENDINGS)[number];

export const RankedMatchPlayer = RankedPlayer.extend({
  seat: z.number().int(),
  nation: z.number().int(),
  /** The rating before and after a match that counts, else null. */
  before: z.number().int().nullable(),
  after: z.number().int().nullable(),
});
export type RankedMatchPlayer = z.infer<typeof RankedMatchPlayer>;

export const RankedMatch = z.object({
  id: z.string(),
  season: z.number().int(),
  state: z.enum(RANKED_MATCH_STATES),
  map: z.string(),
  /** How many times faster than the plain game the match ran. */
  speed: z.number(),
  relay: z.string(),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
  /** The tick of the match it ended on, when the relay knew it. */
  tick: z.number().int().nullable(),
  /** The account that won a match that counts, else null. */
  winner: z.string().nullable(),
  /** Null where a settled match broke off because the loser's game was not the recorded one, and where there
   *  is none to tell. Undefined for one this game cannot name. */
  ending: z.enum(RANKED_ENDINGS).nullable().optional().catch(undefined),
  /** The share of the points a repeated game against the same person counts for; null for one that does not count. */
  weight: z.number().nullable(),
  /** Whether the server holds a recording of the match to watch. */
  recorded: z.boolean(),
  players: z.array(RankedMatchPlayer),
});
export type RankedMatch = z.infer<typeof RankedMatch>;

/** Whether the match was over before its game began, so that there is nothing to watch. One its server broke
 *  off names tick 0 wherever it stood. */
export const rankedOverUnplayed = ({ tick, ending }: Pick<RankedMatch, 'tick' | 'ending'>): boolean =>
  tick === 0 && ending !== 'server';

export const RankedConfigAnswer = z.object({
  /** Whether a new match may start now. */
  open: z.boolean(),
  season: RankedSeason.nullable(),
  settings: RankedSettings.nullable(),
  /** The only relays with ranked games, whatever another one says of itself. */
  relays: z.array(RankedRelay),
});
export type RankedConfigAnswer = z.infer<typeof RankedConfigAnswer>;

export const RankedSeasonsAnswer = z.object({
  /** The newest first. */
  seasons: z.array(RankedSeason),
});
export type RankedSeasonsAnswer = z.infer<typeof RankedSeasonsAnswer>;

export const RankedLadderAnswer = z.object({
  /** The season shown; null before the first one. */
  season: RankedSeason.nullable(),
  /** Players the filters leave. */
  total: z.number().int(),
  /** How many of them come before the first row. */
  offset: z.number().int(),
  rows: z.array(RankedStanding.extend({ player: RankedPlayer, region })),
});
export type RankedLadderAnswer = z.infer<typeof RankedLadderAnswer>;

export const RankedMatchesAnswer = z.object({
  total: z.number().int(),
  offset: z.number().int(),
  /** The latest first. */
  matches: z.array(RankedMatch),
});
export type RankedMatchesAnswer = z.infer<typeof RankedMatchesAnswer>;

export const RankedProfileAnswer = z.object({
  player: RankedPlayer,
  /** The season all but the badges and `seasons` is about. */
  season: RankedSeason.nullable(),
  region,
  /** Null before the player's first settled match. */
  standing: RankedStanding.nullable(),
  /** The rating after each settled match, the oldest first. */
  history: z.array(z.object({ at: z.iso.datetime(), rating: z.number().int() })),
  /** The first page of the player's matches. */
  matches: RankedMatchesAnswer,
  /** What the player won and lost against the account named as the viewer; null without one. */
  against: z.object({ won: z.number().int(), lost: z.number().int() }).nullable(),
  /** First to third places of final seasons, the newest first. */
  badges: z.array(z.object({ season: z.number().int(), name: z.string(), place: z.number().int() })),
  /** Where the player stands in every season they have a place in, the newest first. */
  seasons: z.array(
    RankedStanding.pick({ place: true, rating: true, won: true, lost: true }).extend({
      season: z.number().int(),
      name: z.string(),
    }),
  ),
});
export type RankedProfileAnswer = z.infer<typeof RankedProfileAnswer>;

export const RankedMatchAnswer = z.object({ match: RankedMatch });
export type RankedMatchAnswer = z.infer<typeof RankedMatchAnswer>;
