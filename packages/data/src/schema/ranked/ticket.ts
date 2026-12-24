import { z } from 'zod';
import { RequestError } from '../account/errors.js';
import { RANKED_REGIONS } from './ladder.js';

/** What `POST /v1/ranked/tickets` takes and answers. A ticket proves the account to one relay, once and
 *  within two minutes, so a game asks for it right before it creates or joins a ranked room. */

const RELAY_ID = z.string().regex(/^[a-z0-9-]{1,16}$/);

export const RankedTicketRequest = z.object({
  /** The relay the room is on, such as `eu`. */
  relay: RELAY_ID,
  /** Where the player says they play from; the ladder shows the last one named. */
  region: z.enum(RANKED_REGIONS),
});
export type RankedTicketRequest = z.infer<typeof RankedTicketRequest>;

export const RankedTicketAnswer = z.object({
  /** Opaque to the game. */
  ticket: z.string(),
  expiresAt: z.iso.datetime(),
});
export type RankedTicketAnswer = z.infer<typeof RankedTicketAnswer>;

const code = <const Code extends string>(error: Code) => z.object({ error: z.literal(error) });

/** What the route may answer instead. */
export const RankedTicketError = z.discriminatedUnion('error', [
  ...RequestError.options,
  /** No ranked match may start now. */
  code('rankedClosed'),
  /** The operator keeps the account from ranked matches. */
  code('rankedBanned'),
  /** The account still plays a match on another relay. */
  code('matchRunning').extend({ match: z.string(), relay: z.string() }),
  /** No official relay is called so. */
  code('relayUnknown'),
]);
export type RankedTicketError = z.infer<typeof RankedTicketError>;
