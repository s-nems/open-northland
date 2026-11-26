import type { MapScriptLine } from '../../schema/maps/script.js';
import {
  idNumber,
  KEEP_GROUP_NUMBER,
  NAMED_SEAT_PLAYER,
  SUB_MAP_CAMPAIGN_ID,
  UNTAGGED_GROUP_NUMBER,
} from '../ids.js';
import {
  GOAL_FIELDS,
  type GoalLine,
  type LineField,
  RESULT_FIELDS,
  type ResultLine,
  storedIn,
} from '../lines.js';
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

type LineKey = 'goal' | 'result';
type Token = string | number;
type PlaceKind = Place['kind'];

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

/** The mission object id a group field holds. */
function groupNumber(scope: LineScope, value: string, where: string): number {
  if (value === 'untagged') return UNTAGGED_GROUP_NUMBER;
  if (value === 'keep') return KEEP_GROUP_NUMBER;
  return named(scope.groups, value, where).number;
}

/** The tokens `field` of a typed line lowers to, in the order its parameters read them. */
function fieldTokens(scope: LineScope, field: LineField, stored: unknown, where: string): Token[] {
  const value = filled(stored, where);
  switch (field.value) {
    case 'seat':
    case 'wildSeat':
    case 'everySeat':
      return [typeof value === 'number' ? value : NAMED_SEAT_PLAYER];
    case 'point': {
      const { hx, hy } = placeOf(scope, String(value), 'point', where);
      return [hx, hy];
    }
    case 'area':
    case 'areaOrWholeMap': {
      // Any zero in the point or range reveals the whole map; three say so plainly.
      if (value === 'wholeMap') return [0, 0, 0];
      const { hx, hy, range } = placeOf(scope, String(value), 'area', where);
      return [hx, hy, range];
    }
    case 'square': {
      const { hx, hy, half } = placeOf(scope, String(value), 'square', where);
      return [hx, hy, half];
    }
    case 'people':
    case 'peopleOrKeep':
    case 'vehicles':
    case 'buildings':
    case 'animals':
      return [groupNumber(scope, String(value), where)];
    case 'rule':
      return [named(scope.rules, String(value), where)];
    case 'text':
    case 'page':
      return [idNumber(String(value))];
    case 'tribute':
      return [named(scope.tributes, String(value), where).slot];
    case 'signal':
      return [named(scope.signals, String(value), where).slot];
    case 'map':
    case 'separateMap': {
      if (typeof value === 'string') {
        const at = scope.subMaps.indexOf(value);
        if (at < 0) throw new ScriptNotLowered('danglingReference', `${where} (${value})`);
        return [SUB_MAP_CAMPAIGN_ID, at + 1];
      }
      const pair = value as { readonly campaign: number; readonly mission: number };
      return [pair.campaign, pair.mission];
    }
    case 'flag':
      return [value === true ? 1 : 0];
    case 'tribe':
    case 'job':
    case 'vehicleType':
    case 'good':
    case 'houseType':
    case 'house':
    case 'landscape':
    case 'stance':
    case 'range':
    case 'seconds':
    case 'mask':
    case 'integer':
    case 'marker':
    case 'bit':
    case 'infoLine':
      return [value as Token];
  }
}

/**
 * One condition or action as the line the game decodes: a raw line's tokens as they stand, a typed
 * line's opcode and the tokens of its fields in its opcode's parameter order. Throws
 * `ScriptNotLowered` for an empty field or an id that names nothing.
 */
export function lowerLine(
  scope: LineScope,
  key: LineKey,
  line: GoalLine | ResultLine,
  where: string,
): MapScriptLine {
  if (line.op === 'raw') return { key, values: [...line.tokens] };
  const table: Readonly<Record<string, readonly LineField[]>> = key === 'goal' ? GOAL_FIELDS : RESULT_FIELDS;
  const values: string[] = [line.op];
  for (const field of table[line.op] ?? []) {
    const tokens = fieldTokens(scope, field, storedIn(line, field.name), `${where}.${field.name}`);
    for (const token of tokens) values.push(String(token));
  }
  return { key, values };
}
