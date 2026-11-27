import { MISSION_SPAWN_HUMANS } from '@open-northland/data';
import type {
  AreaId,
  GroupId,
  PageId,
  PointId,
  ResultLine,
  Seat,
  SubMapId,
} from '@open-northland/data/map-format';
import type { MapContent } from '../../model/index.js';
import { type Trigger, triggerLines } from './trigger.js';
import type { Troop } from './waves.js';
import {
  type PageChoice,
  type PlaceChoice,
  type RecipeEdit,
  type RecipeRule,
  type RecipeWriter,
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

/** The names the recipe writes in the author's language: its folder's and its rule's, a new page's, the
 *  groups of the men and of the ship that carries them, the rules that let them ashore and that see them
 *  arrive, and the area they arrive in. */
export interface ReinforcementNames {
  readonly folder: string;
  readonly rule: string;
  readonly page: string;
  readonly men: string;
  readonly ship: string;
  readonly ashore: string;
  readonly arrived: string;
  readonly landing: string;
}

/** Editor design value: the hexes round the arrival point the men stepping ashore are seen in, the reach
 *  a dock finds its mooring in and one more. */
export const LANDING_REACH = 10;

/**
 * „Posiłki”: once the trigger holds, the seat gets the men at the arrival point, then the camera moves
 * there and the page shows. By ship they appear on the shore by a ship with its commander, which takes
 * them aboard and moors at the arrival point; a second rule lets them ashore once all are aboard, so the
 * ship lets them off as it moors, whoever plays the seat, and a third moves the camera and shows the page
 * once one of them stands at the arrival point.
 */
export function reinforcements(
  map: MapContent,
  subMap: SubMapId | null,
  values: Reinforcements,
  names: ReinforcementNames,
): RecipeEdit {
  const men = values.troops.reduce((sum, troop) => sum + troop.amount, 0);
  const most =
    values.ship === null ? MISSION_SPAWN_HUMANS : Math.min(MISSION_SPAWN_HUMANS, values.ship.seats);
  if (values.troops.length === 0 || men > most)
    throw new RangeError(`rules: reinforcements bring 1 to ${most} men, not ${men}`);
  const { ship } = values;
  return writeRecipe(map, subMap, names.folder, (writer) =>
    ship === null ? byLand(writer, values, names) : bySea(writer, values, ship, names),
  );
}

/** One rule: the men at the arrival point, the camera there and the page. */
function byLand(writer: RecipeWriter, values: Reinforcements, names: ReinforcementNames): RecipeRule[] {
  const conditions = triggerLines(writer, values.trigger);
  const arrival = writer.place(values.arrival);
  const page = values.page === null ? undefined : writer.page(values.page, names.page);
  const [id] = writer.ruleIds(1) ?? [];
  if (conditions === null || arrival === null || page === null || id === undefined) return [];
  return [
    {
      id,
      label: names.rule,
      active: true,
      conditions,
      actions: [...menAt(values, arrival, NO_GROUP), ...arrivedLines(values, arrival, page)],
    },
  ];
}

/** The rule that sails the men, the rule that lets them ashore, and the one that sees them arrive. */
function bySea(
  writer: RecipeWriter,
  values: Reinforcements,
  ship: ReinforcementShip,
  names: ReinforcementNames,
): RecipeRule[] {
  const conditions = triggerLines(writer, values.trigger);
  const arrival = writer.place(values.arrival);
  const board = writer.place(ship.board);
  const at = writer.place(ship.at);
  // The ship's commander carries the ship's number, which must name no person of the men's group, or he
  // would step ashore with them: each group takes a number the other kind's groups lack.
  const people = writer.group({ label: names.men, members: [] }, 'people', ['vehicles']);
  const vehicles = writer.group({ label: names.ship, members: [] }, 'vehicles', ['people']);
  const sees = values.camera || values.page !== null;
  const landing = sees && arrival !== null ? landingArea(writer, arrival, names.landing) : undefined;
  const page = values.page === null ? undefined : writer.page(values.page, names.page);
  const ids = writer.ruleIds(sees ? SEEN_RULES : UNSEEN_RULES);
  const [sail, ashore, seen] = ids ?? [];
  if (conditions === null || arrival === null || board === null || at === null) return [];
  if (people === null || vehicles === null || landing === null || page === null) return [];
  if (sail === undefined || ashore === undefined) return [];
  const sailing: ResultLine[] = [
    ...menAt(values, board, people),
    {
      op: 'SetVehicle',
      player: values.player,
      tribe: values.tribe,
      vehicleType: ship.vehicleType,
      point: at,
      vehicles,
      withCaptain: true,
    },
    { op: 'AttachHumanToVehicle', people, vehicles },
    { op: 'DockVehicle', vehicles, point: arrival },
    { op: 'ActivateMission', rule: ashore },
    ...(seen === undefined ? [] : [{ op: 'ActivateMission', rule: seen } as const]),
  ];
  const rules: RecipeRule[] = [
    { id: sail, label: names.rule, active: true, conditions, actions: sailing },
    {
      id: ashore,
      label: names.ashore,
      active: false,
      conditions: [{ op: 'IsHumanInVehicle', people, vehicles }],
      actions: [{ op: 'DetachHumanFromVehicle', people }],
    },
  ];
  if (seen === undefined || landing === undefined) return rules;
  return [
    ...rules,
    {
      id: seen,
      label: names.arrived,
      active: false,
      conditions: [{ op: 'FindPosByHumans', people, area: landing }],
      actions: arrivedLines(values, arrival, page),
    },
  ];
}

/** Rules by ship: the sailing and the going ashore, and the arrival seen where it moves the camera or
 *  shows a page. */
const UNSEEN_RULES = 2;
const SEEN_RULES = 3;

/** The men of each profession at `point`, into `people`. */
function menAt(values: Reinforcements, point: PointId, people: GroupId | typeof NO_GROUP): ResultLine[] {
  return values.troops.map(({ job, amount }) => ({
    op: 'SetHumanX',
    player: values.player,
    tribe: values.tribe,
    job,
    point,
    people,
    behaviour: NO_TRAITS,
    amount,
  }));
}

/** The camera at the arrival point and the page, as asked. */
function arrivedLines(values: Reinforcements, arrival: PointId, page: PageId | undefined): ResultLine[] {
  return [
    ...(values.camera ? [{ op: 'SetCameraPosition', point: arrival } as const] : []),
    ...(page === undefined ? [] : [{ op: 'PlayCutscene', page, replay: false } as const]),
  ];
}

/** A new area of {@link LANDING_REACH} round the arrival point `arrival`, named `label`. */
function landingArea(writer: RecipeWriter, arrival: PointId, label: string): AreaId | null {
  const point = writer.script().places.find((place) => place.id === arrival);
  if (point === undefined) return null;
  return writer.place({ place: { kind: 'area', hx: point.hx, hy: point.hy, range: LANDING_REACH }, label });
}
