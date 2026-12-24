import type { RelayPing } from './ping.js';

/** The pings of the relays whose rooms the hall lists, each measured once per screen. */
export function relayPings(ping: RelayPing, onMeasured: () => void) {
  /** By address; null while it is measured, and for a relay that did not answer. */
  const pings = new Map<string, number | null>();
  let disposed = false;
  return {
    of: (url: string): number | null => pings.get(url) ?? null,
    measure(urls: readonly string[]): void {
      for (const url of urls) {
        if (pings.has(url)) continue;
        pings.set(url, null);
        void ping(url).then((ms) => {
          if (disposed || ms === null) return;
          pings.set(url, ms);
          onMeasured();
        });
      }
    },
    dispose(): void {
      disposed = true;
    },
  };
}
