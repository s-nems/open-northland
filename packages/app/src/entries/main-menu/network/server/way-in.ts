import type { CredentialsResult } from './journey.js';
import { type MeasuredRegions, relayKey } from './region-pings.js';

/** How long a player waits on their whole way in for the pings of every region, before the best of those that are
 *  in will do. A design value. */
const PINGS_PATIENCE_MS = 1500;

/** A relay to try. */
export interface RelayCandidate {
  readonly url: string;
  /** It let this browser in before and may still know it, so no ticket is asked for until it wants one. */
  readonly known: boolean;
  /** Those for it, where they were asked for ahead. */
  readonly credentials?: Promise<CredentialsResult>;
  /** How often its link may fail before the player goes on; once when left out. */
  readonly tries?: number;
}

/** The relays a player tries one after another until one lets them in. */
export interface WayIn {
  /** The next one, each once; null after the last. */
  next(): Promise<RelayCandidate | null>;
}

/** The way to one relay alone. */
export function wayTo(relay: RelayCandidate | Promise<RelayCandidate>): WayIn {
  let left: RelayCandidate | Promise<RelayCandidate> | null = relay;
  return {
    async next() {
      const now = left;
      left = null;
      return now;
    },
  };
}

/** The way into the lobby all the official relays share: to `first` where there is one, which may show only once
 *  the official relays are known, else to the region with the lowest ping, and from each that does not let the
 *  player in to the next. */
export function wayIntoLobby(
  regions: MeasuredRegions,
  first: () => Promise<RelayCandidate | null> | RelayCandidate | null = () => null,
  /** Those that did not let the player in just before. */
  refused: readonly string[] = [],
): WayIn {
  const tried = refused.map(relayKey);
  const isLeft = ({ url }: Pick<RelayCandidate, 'url'>): boolean => !tried.includes(relayKey(url));
  const firstLeft = async (): Promise<RelayCandidate | null> => {
    const relay = await first();
    return relay !== null && isLeft(relay) ? relay : null;
  };
  const nearest = (): RelayCandidate | null => {
    // One that answers no ping comes last, but it does: something on the player's side may stop the pings alone.
    const region =
      regions.fastest(tried) ??
      regions.regions.find((region) => isLeft(region) && regions.of(region.url) !== null) ??
      regions.regions.find(isLeft);
    return region === undefined ? null : { url: region.url, known: false };
  };
  let patientUntil: number | undefined;
  return {
    async next() {
      let relay = await firstLeft();
      if (relay === null) {
        const now = performance.now();
        patientUntil ??= now + PINGS_PATIENCE_MS;
        await regions.measured(Math.max(0, patientUntil - now));
        relay = (await firstLeft()) ?? nearest();
      }
      if (relay !== null) tried.push(relayKey(relay.url));
      return relay;
    },
  };
}
