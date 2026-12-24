import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { node } from '../../../dom.js';
import { paintMapThumb } from '../../../map-select/card.js';

/** The maps of the pool as the room knows them. */
export interface PoolMaps {
  /** Null for a map this game does not have. */
  readonly item: (mapId: string) => MapSelectItem | null;
  readonly title: (mapId: string) => string;
}

/** Fills `host` with a map's picture and name, for a tile of the pool. */
export function fillMapTile(host: HTMLElement, mapId: string, maps: PoolMaps): void {
  const picture = node('span', 'main-menu__map-thumb network-pool__picture');
  const item = maps.item(mapId);
  if (item !== null) paintMapThumb(picture, item);
  host.replaceChildren(picture, node('strong', 'network-pool__name', maps.title(mapId)));
}
