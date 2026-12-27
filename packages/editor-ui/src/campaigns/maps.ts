import { localizedMapText } from '@open-northland/content/map/strings';
import { loadMapSources } from '@open-northland/content/map-source/index';
import type { MapTextLanguage } from '@open-northland/data';
import { bcp47Tag, compareLabels } from '@open-northland/i18n';
import { shownMapText } from '../shell/map-text.js';

/** A map a campaign may take as a mission. */
export interface CampaignMap {
  readonly id: string;
  readonly name: string;
  /** The author's own map, which travels in the campaign's file. */
  readonly own: boolean;
  /** A map every copy of the game holds. */
  readonly ships: boolean;
}

/** Every map on this device that opens, by name, the author's own first. */
export async function campaignMaps(language: MapTextLanguage): Promise<ReadonlyMap<string, CampaignMap>> {
  const compare = compareLabels(bcp47Tag());
  const maps = (await loadMapSources())
    .filter((source) => !source.stale)
    .map(({ entry, editor, catalog, local }) => ({
      id: entry.id,
      name: shownMapText(localizedMapText(entry.name, language) ?? entry.id),
      own: editor === true,
      ships: catalog === undefined && local === undefined,
    }))
    .sort((a, b) => Number(b.own) - Number(a.own) || compare(a.name, b.name) || a.id.localeCompare(b.id));
  return new Map(maps.map((map) => [map.id, map]));
}
