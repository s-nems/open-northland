import { relayAddressKey } from '@open-northland/data';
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

const REMEASURE_MS = 30_000;

/** Measures the regions while they are on the screen and the page is visible. */
export function measuredRegions(ping: RelayPing) {
  let regions: readonly RelayRegion[] = RELAY_REGIONS;
  /** The accounts server named its relays, or none is to be had from it. */
  let listed = false;
  /** By address key, the last answer of each relay. */
  const pings = new Map<string, number | null>();
  const asking = new Set<string>();
  const listeners = new Set<() => void>();
  let shown = false;
  let disposed = false;
  let askedAt = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const tell = (): void => {
    for (const listener of [...listeners]) listener();
  };
  const allMeasured = (): boolean => regions.every(({ url }) => pings.has(keyOf(url)));

  async function ask(url: string): Promise<void> {
    const key = keyOf(url);
    if (asking.has(key)) return;
    asking.add(key);
    const ms = await ping(url);
    asking.delete(key);
    if (disposed || pings.get(key) === ms) return;
    pings.set(key, ms);
    tell();
  }
  const askNew = (): void => {
    for (const { url } of regions) if (!pings.has(keyOf(url))) void ask(url);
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

  const fastest = (without: ReadonlySet<string> = new Set()): RelayRegion | undefined => {
    let best: { readonly region: RelayRegion; readonly ms: number } | undefined;
    for (const region of regions) {
      const ms = pings.get(keyOf(region.url));
      if (ms == null || without.has(region.id)) continue;
      if (best === undefined || ms < best.ms) best = { region, ms };
    }
    return best?.region;
  };
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  return {
    get regions(): readonly RelayRegion[] {
      return regions;
    },
    of: (url: string): number | null | undefined => pings.get(keyOf(url)),
    /** The lowest answered one that `without` does not name by its id. */
    fastest,
    subscribe,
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
    /** Settles once the accounts server's list is there and every region on it measured. After `patienceMs`
     *  it waits for neither, only for the first region to answer or for all of them to fail. */
    measured(patienceMs: number): Promise<void> {
      return new Promise((resolve) => {
        let patient = true;
        const look = (): void => {
          askNew();
          const enough = allMeasured() ? listed || !patient : !patient && fastest() !== undefined;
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

const keyOf = (url: string): string => relayAddressKey(url) ?? url;
const spelled = (regions: readonly RelayRegion[]): string =>
  regions.map(({ id, url }) => `${id} ${keyOf(url)}`).join('\n');
