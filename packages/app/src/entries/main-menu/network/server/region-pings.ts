import { rankedRelayAt, relayAddressKey } from '@open-northland/data';
import type { RelayPing } from './ping.js';
import { RELAY_REGIONS } from './regions.js';

/** An official relay. `id` is its short name; `regionName(id)` words it. */
export interface RelayRegion {
  readonly id: string;
  readonly url: string;
}

/** The official relays and how far each is from the player. */
export interface RegionPings {
  /** The accounts server's list as soon as it is there, alone; before that and without one, those the build
   *  knows. */
  readonly regions: readonly RelayRegion[];
  /** Round trip in ms; undefined while first measured, null for a relay that did not answer. */
  of(url: string): number | null | undefined;
  /** The lowest answered one; undefined while none did. */
  fastest(): RelayRegion | undefined;
  /** After every change of the above. Returns the way to stop. */
  subscribe(listener: () => void): () => void;
}

/** How long after one round of pings the next one is. */
const REMEASURE_MS = 30_000;

/** A relay's address in the one spelling by which addresses compare. */
export const relayKey = (url: string): string => relayAddressKey(url) ?? url;

/** Measures the regions while they are on the screen and the page is visible. */
export function measuredRegions(ping: RelayPing) {
  let regions: readonly RelayRegion[] = RELAY_REGIONS;
  /** The accounts server named its relays, or none is to be had from it. */
  let listed = false;
  /** By address key, the last answer of each relay. */
  const pings = new Map<string, number | null>();
  /** By address key, the questions under way. */
  const asking = new Map<string, Promise<void>>();
  const listeners = new Set<() => void>();
  let shown = false;
  let disposed = false;
  let askedAt = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const tell = (): void => {
    for (const listener of [...listeners]) listener();
  };

  function ask(url: string): Promise<void> {
    const key = relayKey(url);
    const question =
      asking.get(key) ??
      ping(url).then((ms) => {
        asking.delete(key);
        if (disposed || pings.get(key) === ms) return;
        pings.set(key, ms);
        tell();
      });
    asking.set(key, question);
    return question;
  }
  const askNew = (): void => {
    for (const { url } of regions) if (!pings.has(relayKey(url))) void ask(url);
  };
  function next(): void {
    clearTimeout(timer);
    if (disposed || !shown || document.visibilityState === 'hidden') return;
    const wait = askedAt + REMEASURE_MS - performance.now();
    if (wait > 0) {
      askNew();
      timer = setTimeout(next, wait);
      return;
    }
    askedAt = performance.now();
    for (const { url } of regions) void ask(url);
    timer = setTimeout(next, REMEASURE_MS);
  }
  document.addEventListener('visibilitychange', next);

  const fastest = (without: readonly string[] = []): RelayRegion | undefined => {
    const left = without.map(relayKey);
    let best: { readonly region: RelayRegion; readonly ms: number } | undefined;
    for (const region of regions) {
      const ms = pings.get(relayKey(region.url));
      if (ms == null || left.includes(relayKey(region.url))) continue;
      if (best === undefined || ms < best.ms) best = { region, ms };
    }
    return best?.region;
  };
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  const of = (url: string): number | null | undefined => pings.get(relayKey(url));

  return {
    get regions(): readonly RelayRegion[] {
      return regions;
    },
    /** The region of the official relay at `address`; null for any other, whatever it calls itself. */
    at: (address: string): RelayRegion | null => rankedRelayAt(regions, address),
    of,
    /** The lowest answered one but for those at the addresses in `without`. */
    fastest,
    subscribe,
    /** Asks the relay at `url` now, not with the next round. */
    again: ask,
    /** Takes the accounts server's list, empty when none is to be had. */
    list(official: readonly RelayRegion[]): void {
      const now = official.length === 0 ? RELAY_REGIONS : official;
      const same = spelled(now) === spelled(regions);
      if (listed && same) return;
      listed = true;
      if (!same) regions = now;
      tell();
      next();
    },
    /** The regions are on the screen, or they are not. */
    show(on: boolean): void {
      if (on === shown) return;
      shown = on;
      next();
    },
    /** Settles once the accounts server's list is there and every region on it measured; one that was silent
     *  last is asked again, since a single answer may get lost. After `patienceMs` it waits for neither, only for
     *  the first region to answer or for all of them to fail. */
    measured(patienceMs: number): Promise<void> {
      return new Promise((resolve) => {
        let patient = true;
        const look = (): void => {
          askNew();
          const waited = regions.some(({ url }) => typeof of(url) !== 'number' && asking.has(relayKey(url)));
          const enough = waited ? !patient && fastest() !== undefined : listed || !patient;
          if (!disposed && !enough) return;
          clearTimeout(limit);
          stop();
          resolve();
        };
        const limit = setTimeout(() => {
          patient = false;
          look();
        }, patienceMs);
        const stop = subscribe(look);
        // An answer as before tells nobody anything, but ends the wait.
        for (const { url } of regions) if (of(url) === null) void ask(url).then(look);
        look();
      });
    },
    dispose(): void {
      disposed = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', next);
      tell();
      listeners.clear();
    },
  };
}
export type MeasuredRegions = ReturnType<typeof measuredRegions>;

const spelled = (regions: readonly RelayRegion[]): string =>
  regions.map(({ id, url }) => `${id} ${relayKey(url)}`).join('\n');
