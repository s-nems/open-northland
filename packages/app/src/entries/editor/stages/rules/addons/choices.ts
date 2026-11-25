import type { ContentSet } from '@open-northland/data';
import { systems } from '@open-northland/sim';
import { compareLabels } from '../../../../../i18n/index.js';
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
  };
}
