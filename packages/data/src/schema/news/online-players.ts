import { z } from 'zod';
import { type Validated, validated } from './validated.js';

/** How many people are connected to the official relays, as the API serves it at `/v1/online`; null
 *  while no relay answers. */
export const OnlinePlayers = z.object({ players: z.int().nonnegative().nullable() });
export type OnlinePlayers = z.infer<typeof OnlinePlayers>;

export function validateOnlinePlayers(raw: unknown): Validated<OnlinePlayers> {
  return validated(OnlinePlayers, raw);
}
