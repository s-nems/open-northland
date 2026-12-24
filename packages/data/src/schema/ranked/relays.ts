import { z } from 'zod';

/** The relays ranked games are played on, as the operator lists them. */

/** A relay as everybody may know it. */
export const RankedRelay = z.object({
  /** Its short name, such as `eu`. */
  id: z.string(),
  /** The WebSocket address players join it at. */
  url: z.string(),
});
export type RankedRelay = z.infer<typeof RankedRelay>;

/** A WebSocket address in one spelling: the scheme and host in lower case, no default port. */
const webSocketUrl = z.url({ protocol: /^wss?$/, normalize: true });
/** A host and a path, with no name and password before and no query behind. */
const PLAIN = /^wss?:\/\/[^/@?#]+(?:\/[^?#]*)?$/;

/**
 * A relay's address as two spellings of it compare, or null for what is none. `ws` and `wss` stay apart:
 * without TLS anybody on the way can answer in the relay's place.
 */
export function relayAddressKey(address: string): string | null {
  const url = webSocketUrl.safeParse(address.trim()).data;
  return url !== undefined && PLAIN.test(url) ? url.replace(/\/+$/, '') : null;
}

/** The one of `relays` a game connected to `address` really talks to. What a relay calls itself proves
 *  nothing: anybody can run one that says it is official. */
export function rankedRelayAt<Relay extends Pick<RankedRelay, 'url'>>(
  relays: readonly Relay[],
  address: string,
): Relay | null {
  const key = relayAddressKey(address);
  return key === null ? null : (relays.find(({ url }) => relayAddressKey(url) === key) ?? null);
}
