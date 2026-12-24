import { z } from 'zod';
import { ACCOUNT_ID } from '../account/account.js';

/** What `POST /v1/ranked/matches/<id>/report` takes from a player who is signed in: a word to the operator
 *  about somebody in that match, one from each player for each match. */

/** `cheating`: a changed game or anything else that breaks the match. `arranged`: a result agreed
 *  beforehand. `abuse`: insults in the chat. `name`: an offensive name. */
export const RANKED_REPORT_REASONS = ['cheating', 'arranged', 'abuse', 'name', 'other'] as const;
export type RankedReportReason = (typeof RANKED_REPORT_REASONS)[number];

/** In UTF-16 code units, as a text field counts them. */
export const MAX_RANKED_REPORT_NOTE = 500;

export const RankedReportRequest = z.object({
  /** The account reported: one of the two that played. */
  player: z.string().regex(ACCOUNT_ID),
  reason: z.enum(RANKED_REPORT_REASONS),
  /** What the player adds in their own words; may be empty. */
  note: z.string().max(MAX_RANKED_REPORT_NOTE),
});
export type RankedReportRequest = z.infer<typeof RankedReportRequest>;
