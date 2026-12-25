import { type MeasuredRegions, relayKey } from './region-pings.js';

/** How long a player waits for the pings of every region before the best of those that are in will do. A design
 *  value. */
const PINGS_PATIENCE_MS = 1500;

/** A relay to go to. */
export interface Door {
  readonly url: string;
  /** It let this browser in before and may still know it, so no ticket is asked for until it wants one. */
  readonly known: boolean;
}

/** The relays a player tries one after another until one lets them in. */
export interface WayIn {
  /** The next one, each once; null after the last. */
  next(): Promise<Door | null>;
}

/** The way onto one relay alone. */
export function wayTo(url: string): WayIn {
  let tried = false;
  return {
    async next() {
      if (tried) return null;
      tried = true;
      return { url, known: false };
    },
  };
}

/** The way into the lobby all the official relays share: to `first` where there is one, else to the region with
 *  the lowest ping, and from each that does not let the player in to the next. */
export function wayIntoLobby(
  regions: MeasuredRegions,
  first: () => Door | null,
  /** Those that did not let the player in just before. */
  refused: readonly string[] = [],
): WayIn {
  const tried = refused.map(relayKey);
  const isLeft = ({ url }: Pick<Door, 'url'>): boolean => !tried.includes(relayKey(url));
  const firstLeft = (): Door | null => {
    const door = first();
    return door !== null && isLeft(door) ? door : null;
  };
  const nearest = (): Door | null => {
    // One that answers no ping is tried only where none does: something on the player's side may stop the pings
    // alone.
    const silentToo = regions.fastest() === undefined;
    const region =
      regions.fastest(tried) ??
      regions.regions.find((region) => isLeft(region) && (silentToo || regions.of(region.url) !== null));
    return region === undefined ? null : { url: region.url, known: false };
  };
  return {
    async next() {
      let door = firstLeft();
      if (door === null) {
        await regions.measured(PINGS_PATIENCE_MS);
        door = firstLeft() ?? nearest();
      }
      if (door !== null) tried.push(relayKey(door.url));
      return door;
    },
  };
}
