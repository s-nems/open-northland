import { RANKED_REGIONS } from '@open-northland/data';
import { messages } from '@open-northland/i18n';

/** An official relay in the player's language; one this build has no region for goes by its own name. */
export function regionName(relay: string): string {
  const region = RANKED_REGIONS.find((id) => id === relay);
  return region === undefined ? relay : messages().network.regions[region];
}
