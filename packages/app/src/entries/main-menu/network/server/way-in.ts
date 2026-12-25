import type { Introduction } from './journey.js';
import { type MeasuredRegions, relayKey } from './region-pings.js';

/** How long a player waits on their whole way in for the pings of every region, before the best of those that are
 *  in will do. A design value. */
const PINGS_PATIENCE_MS = 1500;

/** A relay to go to. */
export interface Door {
  readonly url: string;
  /** It let this browser in before and may still know it, so no ticket is asked for until it wants one. */
  readonly known: boolean;
  /** The player's introduction there, where it was asked for ahead. */
  readonly introduction?: Promise<Introduction>;
  /** How often its link may fail before the player goes on; once when left out. */
  readonly tries?: number;
}

/** The relays a player tries one after another until one lets them in. */
export interface WayIn {
  /** The next one, each once; null after the last. */
  next(): Promise<Door | null>;
}

/** The way through one door alone. */
export function wayTo(door: Door | Promise<Door>): WayIn {
  let left: Door | Promise<Door> | null = door;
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
  first: () => Promise<Door | null> | Door | null = () => null,
  /** Those that did not let the player in just before. */
  refused: readonly string[] = [],
): WayIn {
  const tried = refused.map(relayKey);
  const isLeft = ({ url }: Pick<Door, 'url'>): boolean => !tried.includes(relayKey(url));
  const firstLeft = async (): Promise<Door | null> => {
    const door = await first();
    return door !== null && isLeft(door) ? door : null;
  };
  const nearest = (): Door | null => {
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
      let door = await firstLeft();
      if (door === null) {
        const now = performance.now();
        patientUntil ??= now + PINGS_PATIENCE_MS;
        await regions.measured(Math.max(0, patientUntil - now));
        door = (await firstLeft()) ?? nearest();
      }
      if (door !== null) tried.push(relayKey(door.url));
      return door;
    },
  };
}
