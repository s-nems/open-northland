import { MISSION_SPAWN_HUMANS } from '@open-northland/data';
import type { GroupId, PointId, ResultLine, Seat } from '@open-northland/data/map-format';
import type { MapContent } from '../../model/index.js';
import { type Trigger, triggerLines } from './trigger.js';
import type { Troop } from './waves.js';
import {
  type GroupChoice,
  type PageChoice,
  type PlaceChoice,
  type RecipeEdit,
  writeRecipe,
} from './writer.js';

/** Reinforcements' men take no behaviour trait. */
const NO_TRAITS = 0;
const NO_GROUP = 'untagged';

/** How reinforcements come by ship: the ship's type and its seats beside the commander's, where it lies
 *  moored at the start, and where its men appear to walk aboard. */
export interface ReinforcementShip {
  readonly vehicleType: string;
  readonly seats: number;
  readonly at: PlaceChoice<'point'>;
  readonly board: PlaceChoice<'point'>;
}

/** What „Posiłki” asks (RULES.md section 5, recipe 12). */
export interface Reinforcements {
  readonly player: Seat;
  /** The tribe the men and the ship are of; the seat's own by default. */
  readonly tribe: string;
  readonly troops: readonly Troop[];
  /** Where the men appear by land, or where the ship moors. */
  readonly arrival: PlaceChoice<'point'>;
  /** Null by land. */
  readonly ship: ReinforcementShip | null;
  /** After a time, once another rule fired, or once someone reached an area. */
  readonly trigger: Extract<Trigger, { readonly kind: 'time' | 'rule' | 'reached' }>;
  /** The camera moves to the arrival point. */
  readonly camera: boolean;
  /** The page shown after; null for none. */
  readonly page: PageChoice | null;
}

/** The names the recipe writes in the author's language: its folder's, its rule's, a new page's, and the
 *  groups of the men and of the ship that carries them. */
export interface ReinforcementNames {
  readonly folder: string;
  readonly rule: string;
  readonly page: string;
  readonly men: string;
  readonly ship: string;
}

/**
 * „Posiłki”: one rule, on at start: once the trigger holds the seat gets the men at the arrival point;
 * by ship they appear on the shore, a ship with its commander lies by it, they board it and it moors at
 * the arrival point. Then the camera moves there and the page shows.
 */
export function reinforcements(
  map: MapContent,
  values: Reinforcements,
  names: ReinforcementNames,
): RecipeEdit {
  const men = values.troops.reduce((sum, troop) => sum + troop.amount, 0);
  const most =
    values.ship === null ? MISSION_SPAWN_HUMANS : Math.min(MISSION_SPAWN_HUMANS, values.ship.seats);
  if (values.troops.length === 0 || men > most)
    throw new RangeError(`rules: reinforcements bring 1 to ${most} men, not ${men}`);
  return writeRecipe(map, names.folder, (writer) => {
    const conditions = triggerLines(writer, values.trigger);
    const arrival = writer.place(values.arrival);
    const { ship } = values;
    const board = ship === null ? undefined : writer.place(ship.board);
    const at = ship === null ? undefined : writer.place(ship.at);
    const group = (choice: GroupChoice, kind: 'people' | 'vehicles') =>
      ship === null ? undefined : writer.group(choice, kind);
    const people = group({ label: names.men, members: [] }, 'people');
    const vehicles = group({ label: names.ship, members: [] }, 'vehicles');
    const page = values.page === null ? undefined : writer.page(values.page, names.page);
    const [id] = writer.ruleIds(1) ?? [];
    if (conditions === null || arrival === null || board === null || at === null) return [];
    if (people === null || vehicles === null || page === null || id === undefined) return [];
    const spawn = board ?? arrival;
    const given = values.troops.map(
      ({ job, amount }): ResultLine => ({
        op: 'SetHumanX',
        player: values.player,
        tribe: values.tribe,
        job,
        point: spawn,
        people: people ?? NO_GROUP,
        behaviour: NO_TRAITS,
        amount,
      }),
    );
    const sailed =
      ship === null || at === undefined || people === undefined || vehicles === undefined
        ? []
        : shipLines(values, ship.vehicleType, at, people, vehicles, arrival);
    const camera: ResultLine[] = values.camera ? [{ op: 'SetCameraPosition', point: arrival }] : [];
    const shown: ResultLine[] = page === undefined ? [] : [{ op: 'PlayCutscene', page, replay: false }];
    return [
      {
        id,
        label: names.rule,
        active: true,
        conditions,
        actions: [...given, ...sailed, ...camera, ...shown],
      },
    ];
  });
}

/** A ship with its commander at `at`, the men's group put aboard it, and its mooring at `arrival`. */
function shipLines(
  values: Reinforcements,
  vehicleType: string,
  at: PointId,
  people: GroupId,
  vehicles: GroupId,
  arrival: PointId,
): ResultLine[] {
  return [
    {
      op: 'SetVehicle',
      player: values.player,
      tribe: values.tribe,
      vehicleType,
      point: at,
      vehicles,
      withCaptain: true,
    },
    { op: 'AttachHumanToVehicle', people, vehicles },
    { op: 'DockVehicle', vehicles, point: arrival },
  ];
}
