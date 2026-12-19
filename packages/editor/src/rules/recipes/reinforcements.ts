import type { PeopleIndex, Seat, SubMapId } from '@open-northland/data';
import { MISSION_SPAWN_HUMANS } from '@open-northland/data';
import type { ActionLine, AreaId, GroupId, PageId, PointId } from '@open-northland/map-format';
import type { MapContent } from '../../model/index.js';
import { NO_GROUP } from '../catalogue.js';
import { figureFor, vehicleTribe } from './figures.js';
import { type Trigger, triggerLines } from './trigger.js';
import type { Troop } from './waves.js';
import {
  type FolderChoice,
  type PageChoice,
  type PlaceChoice,
  type RecipeEdit,
  type RecipeRule,
  type RecipeWriter,
  writeRecipe,
} from './writer.js';

/** How reinforcements come by ship: the ship's type and its seats beside the commander's, where it lies
 *  moored at the start, and where its men appear to walk aboard. */
interface ReinforcementShip {
  readonly vehicleType: string;
  readonly seats: number;
  readonly at: PlaceChoice<'point'>;
  readonly board: PlaceChoice<'point'>;
}

/** What „Posiłki” asks. */
export interface Reinforcements {
  readonly player: Seat;
  /** The tribe the men and the ship are of; the seat's own by default. */
  readonly tribe: string;
  readonly troops: readonly Troop[];
  /** Where the men appear by land, or where the ship moors. */
  readonly arrival: PlaceChoice<'point'>;
  /** Null by land. */
  readonly ship: ReinforcementShip | null;
  readonly trigger: Trigger;
  /** The camera moves to the arrival point. */
  readonly camera: boolean;
  /** The page shown after; null for none. */
  readonly page: PageChoice | null;
}

/** The names the recipe writes in the author's language: its folder's and its rule's, a new page's, the
 *  groups of the men and of the ship that carries them, the rules that let them ashore and that see them
 *  arrive, and the area they arrive in. */
interface ReinforcementNames {
  readonly folder: FolderChoice;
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
  people: PeopleIndex,
): RecipeEdit {
  const men = values.troops.reduce((sum, troop) => sum + troop.amount, 0);
  const most =
    values.ship === null ? MISSION_SPAWN_HUMANS : Math.min(MISSION_SPAWN_HUMANS, values.ship.seats);
  if (values.troops.length === 0 || men > most)
    throw new RangeError(`rules: reinforcements bring 1 to ${most} men, not ${men}`);
  const { ship } = values;
  return writeRecipe(map, subMap, names.folder, (writer) =>
    ship === null ? byLand(writer, values, names, people) : bySea(writer, values, ship, names, people),
  );
}

/** One rule: the men at the arrival point, the camera there and the page. */
function byLand(
  writer: RecipeWriter,
  values: Reinforcements,
  names: ReinforcementNames,
  people: PeopleIndex,
): RecipeRule[] {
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
      actions: [...menAt(writer, values, arrival, NO_GROUP, people), ...arrivedLines(values, arrival, page)],
    },
  ];
}

/** The rule that sails the men, the rule that lets them ashore, and the one that sees them arrive. */
function bySea(
  writer: RecipeWriter,
  values: Reinforcements,
  ship: ReinforcementShip,
  names: ReinforcementNames,
  content: PeopleIndex,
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
  const sailing: ActionLine[] = [
    ...menAt(writer, values, board, people, content),
    {
      kind: 'spawnVehicle',
      seat: values.player,
      ...vehicleTribe(writer.script(), values.player, values.tribe),
      vehicleType: ship.vehicleType,
      point: at,
      into: vehicles,
      withCaptain: true,
    },
    { kind: 'embarkPeople', people, vehicles },
    { kind: 'dockVehicles', vehicles, point: arrival },
    { kind: 'switchOnRule', rule: ashore },
    ...(seen === undefined ? [] : [{ kind: 'switchOnRule', rule: seen } as const]),
  ];
  const rules: RecipeRule[] = [
    { id: sail, label: names.rule, active: true, conditions, actions: sailing },
    {
      id: ashore,
      label: names.ashore,
      active: false,
      conditions: [{ kind: 'peopleAboard', people, vehicles }],
      actions: [{ kind: 'disembarkPeople', people }],
    },
  ];
  if (seen === undefined || landing === undefined) return rules;
  return [
    ...rules,
    {
      id: seen,
      label: names.arrived,
      active: false,
      conditions: [{ kind: 'groupInArea', group: people, area: landing }],
      actions: arrivedLines(values, arrival, page),
    },
  ];
}

/** Rules by ship: the sailing and the going ashore, and the arrival seen where it moves the camera or
 *  shows a page. */
const UNSEEN_RULES = 2;
const SEEN_RULES = 3;

/** The men of each profession at `point`, into group `into`. */
function menAt(
  writer: RecipeWriter,
  values: Reinforcements,
  point: PointId,
  into: GroupId | typeof NO_GROUP,
  content: PeopleIndex,
): ActionLine[] {
  return values.troops.map(({ job, amount }) => ({
    kind: 'spawnPeople',
    seat: values.player,
    figure: figureFor(writer.script(), values.player, values.tribe, job, content),
    point,
    into,
    behavior: [],
    count: amount,
  }));
}

/** The camera at the arrival point and the page, as asked. */
function arrivedLines(values: Reinforcements, arrival: PointId, page: PageId | undefined): ActionLine[] {
  return [
    ...(values.camera ? [{ kind: 'moveCamera', point: arrival } as const] : []),
    ...(page === undefined ? [] : [{ kind: 'showPage', page, current: false } as const]),
  ];
}

/** A new area of {@link LANDING_REACH} round the arrival point `arrival`, named `label`. */
function landingArea(writer: RecipeWriter, arrival: PointId, label: string): AreaId | null {
  const point = writer.script().places.find((place) => place.id === arrival);
  if (point?.kind !== 'point') return null;
  return writer.place({ place: { kind: 'area', hx: point.hx, hy: point.hy, range: LANDING_REACH }, label });
}
