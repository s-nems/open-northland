import type { ContentSet, MapsIndexEntry, MapTextLanguage } from '@open-northland/data';
import { systems } from '@open-northland/sim';
import { compareLabels } from '../../../../../i18n/index.js';
import { listedIn, mapCategory, mapItem } from '../../../../main-menu/map-select/model.js';
import type { ContentNames } from '../content-names.js';

/** A content name a form offers: its slug and its name in the shown language. */
export interface ContentChoice {
  readonly slug: string;
  readonly name: string;
}

/** What the add-on forms offer from the content, each list by name. */
export interface ContentChoices {
  /** The playable tribes. */
  readonly tribes: readonly ContentChoice[];
  /** The trades that fight, soldiers and heroes: the only men a siege spawns. */
  readonly fighters: readonly ContentChoice[];
  readonly buildings: readonly ContentChoice[];
  /** The vehicles that carry people. */
  readonly ships: readonly ContentChoice[];
  /** The land vehicles with a hold. */
  readonly carts: readonly ContentChoice[];
  /** The goods a settler wears or carries in a slot: weapons, armour, tools, shoes, potions, amulets. */
  readonly equipment: readonly ContentChoice[];
  /** The goods a soldier fights with, which a weapon upgrade trades. */
  readonly weapons: readonly ContentChoice[];
}

export function contentChoices(content: ContentSet, names: ContentNames): ContentChoices {
  const compare = compareLabels();
  const choices = (kind: Parameters<ContentNames['content']>[0], slugs: readonly string[]) =>
    slugs.map((slug) => ({ slug, name: names.content(kind, slug) })).sort((a, b) => compare(a.name, b.name));
  const vehicles = content.vehicles;
  const cart = (vehicle: (typeof vehicles)[number]) =>
    !systems.isShipVehicle(vehicle) && !systems.isSiegeVehicle(vehicle);
  return {
    tribes: choices(
      'tribe',
      systems.playableTribes(content).map((tribe) => tribe.id),
    ),
    fighters: choices(
      'job',
      content.jobs.filter((job) => systems.isFighterJobRow(job)).map((job) => job.id),
    ),
    buildings: choices(
      'houseType',
      content.buildings.map((building) => building.id),
    ),
    ships: choices(
      'vehicleType',
      vehicles.filter((vehicle) => systems.isShipVehicle(vehicle)).map((vehicle) => vehicle.id),
    ),
    carts: choices(
      'vehicleType',
      vehicles.filter(cart).map((vehicle) => vehicle.id),
    ),
    equipment: choices(
      'good',
      content.goods.filter((good) => good.equip !== undefined).map((good) => good.id),
    ),
    weapons: choices(
      'good',
      content.goods.filter((good) => good.equip?.category === 'weapon').map((good) => good.id),
    ),
  };
}

/** A map the game lists, as the mode form offers it: its id and its title in the shown language. */
export interface MapChoice {
  readonly id: string;
  readonly title: string;
}

/** The order the mode form offers the menus' maps in: the multiplayer maps, the free single-player
 *  maps, then the tutorial. */
const MAP_ORDER: Readonly<Record<ReturnType<typeof mapCategory>, number>> = {
  multiplayer: 0,
  free: 1,
  tutorial: 2,
  scenes: 3,
};

/**
 * The maps of `entries` a map may be a mode of, titled in `language` (by id without a title): every
 * map a menu lists that is no mode itself, since a menu shows a mode only with such a map. The
 * multiplayer maps come first, then the free single-player maps and the tutorial, each by title.
 */
export function mapChoices(
  entries: readonly MapsIndexEntry[],
  language: MapTextLanguage,
): readonly MapChoice[] {
  const compare = compareLabels();
  return entries
    .map((entry) => mapItem(entry, language))
    .filter((item) => item.mode === undefined && (listedIn(item, 'single') || listedIn(item, 'multiplayer')))
    .map((item) => ({ id: item.id, title: item.title, order: MAP_ORDER[mapCategory(item)] }))
    .sort((a, b) => a.order - b.order || compare(a.title, b.title) || a.id.localeCompare(b.id))
    .map(({ id, title }) => ({ id, title }));
}
