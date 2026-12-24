import { z } from 'zod';
import { ACCOUNT_ID } from '../account/account.js';
import { MAX_RAW_ACCOUNT_NAME } from '../account/name.js';
import { RANKED_REGIONS } from './ladder.js';

/** The queries of `/v1/ranked/*`, parsed from an address; the types are what a client writes into one.
 *  Without a `season` an answer is about the running one. */

const number = z
  .string()
  .regex(/^\d{1,9}$/)
  .transform(Number);
const account = z.string().regex(ACCOUNT_ID);

export const RankedLadderQuery = z.object({
  season: number.optional(),
  region: z.enum(RANKED_REGIONS).optional(),
  offset: number.optional(),
  /** Part of a name, as loosely as names are told apart. */
  q: z.string().max(MAX_RAW_ACCOUNT_NAME).optional(),
  /** Lays the page around this account's row, in place of `offset`. */
  around: account.optional(),
});
export type RankedLadderQuery = z.infer<typeof RankedLadderQuery>;

export const RankedProfileQuery = z.object({
  season: number.optional(),
  /** Whose record against the player to add. */
  viewer: account.optional(),
});
export type RankedProfileQuery = z.infer<typeof RankedProfileQuery>;

/** Here no `season` means every season. */
export const RankedMatchesQuery = z.object({
  season: number.optional(),
  player: account.optional(),
  offset: number.optional(),
});
export type RankedMatchesQuery = z.infer<typeof RankedMatchesQuery>;
