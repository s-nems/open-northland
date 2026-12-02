import type { MissionGoal, MissionResult } from '../../missions/opcodes.js';
import type { MissionNameRef, MissionPoint } from '../../missions/params.js';
import { KEEP_GROUP_NUMBER, NAMED_SEAT_PLAYER, UNTAGGED_GROUP_NUMBER } from '../../missions/params.js';
import { idNumber, SUB_MAP_CAMPAIGN_ID } from '../ids.js';
import {
  type ActionLine,
  type ConditionLine,
  GOAL_FIELDS,
  GOAL_OPCODES,
  type LineField,
  RESULT_FIELDS,
  RESULT_OPCODES,
  storedIn,
  WEATHER_DENSITY_STEP,
} from '../lines.js';
import {
  ANIMAL_TRAITS,
  BUILDING_TRAITS,
  bitOfName,
  CHEST_CONTENTS,
  type MaskTable,
  namesMask,
  PERSON_TRAITS,
} from '../masks.js';
import type { Group, Place } from '../script.js';
import { filled, named, ScriptNotLowered } from './refusal.js';

/** What the lines of a script name by id. */
export interface LineScope {
  readonly places: ReadonlyMap<string, Place>;
  readonly groups: ReadonlyMap<string, Group>;
  /** Each rule's index in run order. */
  readonly rules: ReadonlyMap<string, number>;
  /** Each signal's and tribute's slot. */
  readonly signals: ReadonlyMap<string, { readonly slot: number }>;
  readonly tributes: ReadonlyMap<string, { readonly slot: number }>;
  /** The map's sub-maps, in the order the lowered pairs number them from 1. */
  readonly subMaps: readonly string[];
}

type PlaceKind = Place['kind'];
/** The parameters of the line the game runs, by name. */
type Params = Record<string, unknown>;

/** The parameters of ours a whole-map reveal and a cleared marker are said by. */
const WHOLE_MAP_PARAM = 'wholeMap';
const CLEAR_PARAM = 'clear';
/** The amount the game reads as no limit. */
const NO_LIMIT = 0;
const ORIGIN: MissionPoint = { hx: 0, hy: 0 };

/** The place `id` names, which must be of `kind`. */
export function placeOf<Kind extends PlaceKind>(
  scope: Pick<LineScope, 'places'>,
  id: string,
  kind: Kind,
  where: string,
): Extract<Place, { kind: Kind }> {
  const place = named(scope.places, id, where);
  if (place.kind !== kind) throw new ScriptNotLowered('danglingReference', `${where} (${id})`);
  return place as Extract<Place, { kind: Kind }>;
}

/** The mission object id a group field holds: no group is the number the game keeps for none. */
function groupNumber(scope: LineScope, value: string, where: string): number {
  if (value === 'untagged' || value === 'none') return UNTAGGED_GROUP_NUMBER;
  if (value === 'keep') return KEEP_GROUP_NUMBER;
  return named(scope.groups, value, where).number;
}

const nameRef = (name: unknown): MissionNameRef => ({ ref: 'name', name: String(name) });

/** The table each list of names of a mask's bits is read by. */
const MASK_TABLES = {
  personTraits: PERSON_TRAITS,
  animalTraits: ANIMAL_TRAITS,
  chestContents: CHEST_CONTENTS,
} as const satisfies Readonly<Record<string, MaskTable>>;

/** Writes what `field` holds into the parameters it stands for. */
function lowerField(
  scope: LineScope,
  field: LineField,
  stored: unknown,
  where: string,
  params: Params,
): void {
  const value = filled(stored, where);
  const [first = field.name, second = first] = field.into;
  switch (field.value) {
    case 'seat':
    case 'wildSeat':
    case 'everySeat':
      params[first] = typeof value === 'number' ? value : NAMED_SEAT_PLAYER;
      return;
    case 'point':
    case 'pointOrClear': {
      const clear = value === 'clear';
      const { hx, hy } = clear ? ORIGIN : placeOf(scope, String(value), 'point', where);
      // A point of two number parameters gives each its coordinate.
      if (field.into.length > 1) {
        params[first] = hx;
        params[second] = hy;
      } else params[first] = { hx, hy };
      if (field.value === 'pointOrClear') params[CLEAR_PARAM] = clear;
      return;
    }
    case 'area':
    case 'areaOrWholeMap': {
      const whole = value === 'wholeMap';
      const place = whole ? { ...ORIGIN, range: 0 } : placeOf(scope, String(value), 'area', where);
      params[first] = { hx: place.hx, hy: place.hy };
      params[second] = place.range;
      if (field.value === 'areaOrWholeMap') params[WHOLE_MAP_PARAM] = whole;
      return;
    }
    case 'square': {
      const { hx, hy, range } = placeOf(scope, String(value), 'square', where);
      params[first] = { hx, hy };
      params[second] = range;
      return;
    }
    case 'people':
    case 'vehicles':
    case 'buildings':
    case 'animals':
    case 'newPeople':
    case 'newPeopleOrKeep':
    case 'newVehicles':
    case 'newBuildings':
    case 'newAnimals':
      params[first] = groupNumber(scope, String(value), where);
      return;
    case 'rule':
      params[first] = named(scope.rules, String(value), where);
      return;
    case 'text':
    case 'page':
      params[first] = idNumber(String(value));
      return;
    case 'tribute':
      params[first] = named(scope.tributes, String(value), where).slot;
      return;
    case 'signal':
      params[first] = named(scope.signals, String(value), where).slot;
      return;
    case 'map':
    case 'separateMap': {
      if (typeof value === 'string') {
        const at = scope.subMaps.indexOf(value);
        if (at < 0) throw new ScriptNotLowered('danglingReference', `${where} (${value})`);
        params[first] = SUB_MAP_CAMPAIGN_ID;
        params[second] = at + 1;
        return;
      }
      const pair = value as { readonly campaign: number; readonly mission: number };
      params[first] = pair.campaign;
      params[second] = pair.mission;
      return;
    }
    case 'tribe':
    case 'job':
    case 'vehicleType':
    case 'good':
    case 'houseType':
      params[first] = nameRef(value);
      return;
    case 'limit':
      params[first] = value === 'all' ? NO_LIMIT : value;
      return;
    case 'weather':
      params[first] = value === 'snow';
      return;
    case 'density':
      params[first] = Number(value) / WEATHER_DENSITY_STEP;
      return;
    case 'personTraits':
    case 'animalTraits':
    case 'chestContents':
      params[first] = namesMask(MASK_TABLES[field.value], value as readonly string[]);
      return;
    case 'buildingTrait':
      params[first] = bitOfName(BUILDING_TRAITS, String(value));
      return;
    case 'house':
    case 'landscape':
    case 'stance':
    case 'flag':
    case 'range':
    case 'seconds':
    case 'integer':
    case 'count':
    case 'atLeastOne':
    case 'landscapeSize':
    case 'marker':
    case 'infoLine':
      params[first] = value;
      return;
  }
}

/**
 * The parameters the game reads of a line of `fields`, each field written under the names it stands
 * for; a field the line leaves out reads as its default. Throws `ScriptNotLowered` for an empty field
 * or an id that names nothing.
 */
export function lowerFields(
  scope: LineScope,
  fields: readonly LineField[],
  line: ConditionLine | ActionLine,
  where: string,
): Params {
  const params: Params = {};
  for (const field of fields)
    lowerField(scope, field, storedIn(line, field), `${where}.${field.name}`, params);
  return params;
}

// The field tables drive the shapes, so each built line is asserted into the union they describe.
/** One condition as the goal the game runs. */
export function lowerGoal(scope: LineScope, line: ConditionLine, where: string): MissionGoal {
  const params = lowerFields(scope, GOAL_FIELDS[line.kind], line, where);
  return { opcode: GOAL_OPCODES[line.kind], ...params } as MissionGoal;
}

/** One action as the result the game runs. */
export function lowerResult(scope: LineScope, line: ActionLine, where: string): MissionResult {
  const params = lowerFields(scope, RESULT_FIELDS[line.kind], line, where);
  return { opcode: RESULT_OPCODES[line.kind], ...params } as MissionResult;
}
