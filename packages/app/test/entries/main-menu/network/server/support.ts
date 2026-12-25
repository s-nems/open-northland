import type { RegionPings } from '../../../../../src/entries/main-menu/network/server/region-pings.js';

export const EU = { id: 'eu', url: 'wss://eu.test' };
export const NA = { id: 'na', url: 'wss://na.test' };
export const AP = { id: 'ap', url: 'wss://ap.test' };

type Reading = number | null | undefined;

/** Three official regions with the pings the test gives them by id; a region left out is still measured. */
export function regionsAt(first: Readonly<Record<string, Reading>>) {
  let now = first;
  const listeners = new Set<() => void>();
  const regions = [EU, NA, AP];
  const of = (url: string): Reading => now[regions.find((region) => region.url === url)?.id ?? ''];
  const pings: RegionPings = {
    regions,
    of,
    fastest: () =>
      regions
        .filter(({ url }) => typeof of(url) === 'number')
        .sort((a, b) => (of(a.url) ?? 0) - (of(b.url) ?? 0))[0],
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    pings,
    measure(next: Readonly<Record<string, Reading>>): void {
      now = next;
      for (const listener of [...listeners]) listener();
    },
    listeners,
  };
}
