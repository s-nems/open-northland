import type { RankedRegion } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';

/** The official relays this build knows, in the order they are tried while no ping tells them apart. The API counts
 *  the players of the same relays: `DEFAULT_RELAYS` in `packages/api/src/config.ts`. */
export const RELAY_REGIONS: readonly { readonly id: RankedRegion; readonly url: string }[] = [
  { id: 'eu', url: 'wss://relay-eu.opennorthland.org' },
  { id: 'na', url: 'wss://relay-na.opennorthland.org' },
  { id: 'ap', url: 'wss://relay-ap.opennorthland.org' },
];

/** An official relay in the player's language; one this build has no region for goes by its own name. */
export function regionName(relay: string): string {
  const region = RELAY_REGIONS.find(({ id }) => id === relay);
  return region === undefined ? relay : messages().network.regions[region.id];
}

/** What a player in the lobby reads of an official relay that does not answer. */
export const silentRegionText = (relay: string): string =>
  formatMessage(messages().network.entry.regionSilent, { region: regionName(relay) });
