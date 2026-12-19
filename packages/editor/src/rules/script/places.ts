import { INT32_MAX } from '@open-northland/data';
import {
  type AreaId,
  type GroupId,
  isPointOrArea,
  type NodePlace,
  type Place,
  type PointId,
  type Route,
  type ScriptDocument,
  type SquareId,
} from '@open-northland/map-format';
import { type RuleStep, ruleStep, type ScriptEdit } from './edit.js';
import { rewritten, ruleEdit } from './rules.js';
import type { PlaceKind } from './things.js';

/** Where a place lies: its node and, for an area or a square, its size in hexes. */
export interface PlaceSpot {
  readonly hx: number;
  readonly hy: number;
  /** An area's range or a square's half side; a point has none. */
  readonly size?: number;
}

const MOVE_STEP = { point: 'movePoint', area: 'moveArea', square: 'moveSquare' } as const satisfies Record<
  NodePlace['kind'],
  RuleStep
>;
const SIZE_STEP = { area: 'areaRange', square: 'squareHalf' } as const satisfies Record<
  Exclude<PlaceKind, 'point' | 'route'>,
  RuleStep
>;

/** The size place `place` reaches, 0 for a point and for a route. */
export function placeSize(place: Place): number {
  return 'range' in place ? place.range : 0;
}

/** An area's range or a square's half side as the game reads it, in hexes: 0 holds the centre alone,
 *  and a size past the map's edge reaches the whole map. */
export const PLACE_SIZE = { min: 0, max: INT32_MAX } as const;

/** A map's half-cell lattice, `width` by `height` nodes. */
interface Lattice {
  readonly width: number;
  readonly height: number;
}

/**
 * The size of an area or a square that reaches the whole map from anywhere on it, whatever reads it: the
 * lattice's width and height in nodes together, the range past which the game reveals the whole map. A
 * tint's disc and a computer plan's range reach less far than a rule's range of the same number.
 */
export function wholeMapSize(nodes: Lattice): number {
  return nodes.width + nodes.height;
}

/** Whether area or square `place` reaches the whole map ({@link wholeMapSize}); a point or a route
 *  never. */
export function coversMap(place: Place, nodes: Lattice): boolean {
  return 'range' in place && place.range >= wholeMapSize(nodes);
}

/**
 * Place `id` at `spot`: its node and, for an area or a square, its size when `spot` gives one. The step
 * names a move when the node changes, else the new size; the script stays as it was when neither does.
 * Every rule that names the place follows it.
 */
export function setPlaceSpot(
  script: ScriptDocument,
  id: PointId | AreaId | SquareId,
  spot: PlaceSpot,
): ScriptEdit {
  const at = script.places.findIndex((place) => place.id === id);
  const place = script.places[at];
  if (place === undefined || place.kind === 'route') throw new Error(`rules: the script has no place ${id}`);
  const { hx, hy, size = placeSize(place) } = spot;
  if (![hx, hy, size].every(Number.isInteger) || size < 0)
    throw new RangeError(`rules: no place at ${hx}, ${hy} of size ${size}`);
  const moved = hx !== place.hx || hy !== place.hy;
  const step = moved || place.kind === 'point' ? MOVE_STEP[place.kind] : SIZE_STEP[place.kind];
  if (!moved && size === placeSize(place)) return ruleEdit(script, script, ruleStep(step));
  const next: Place = place.kind === 'point' ? { ...place, hx, hy } : { ...place, hx, hy, range: size };
  const places = script.places.map((each, index) => (index === at ? next : each));
  return ruleEdit(script, { ...script, places }, ruleStep(step));
}

/** Place `id` standing where group `group` stands, or on its own node again for null; the script as it was
 *  where nothing changes. A square follows none. */
export function setPlaceFollows(
  script: ScriptDocument,
  id: PointId | AreaId,
  group: GroupId | null,
): ScriptEdit {
  const places = rewritten(script.places, (place) => {
    if (!isPointOrArea(place) || place.id !== id || (place.follows ?? null) === group) return place;
    const { follows: _, ...standing } = place;
    return group === null ? standing : { ...place, follows: group };
  });
  return ruleEdit(
    script,
    places === script.places ? script : { ...script, places },
    ruleStep('placeFollows'),
  );
}

/** `place` as it stands when the map starts: one that follows a group where the group's first placed
 *  member stands; on its own node while the group has none placed. */
export function placeAtStart<Kind extends Place>(place: Kind, units: ScriptDocument['units']): Kind {
  if (!isPointOrArea(place) || place.follows === undefined) return place;
  const leader = units.find((unit) => 'group' in unit && unit.group === place.follows);
  return leader === undefined ? place : { ...place, hx: leader.hx, hy: leader.hy };
}

/** The node a place is found at: its own, or the first a route leads through. */
export function firstNode(place: Pick<Route, 'kind' | 'nodes'> | Pick<NodePlace, 'kind' | 'hx' | 'hy'>): {
  readonly hx: number;
  readonly hy: number;
} {
  const node = place.kind === 'route' ? place.nodes[0] : place;
  // The format holds a route to two nodes at least.
  if (node === undefined) throw new RangeError('rules: a route holds no node');
  return { hx: node.hx, hy: node.hy };
}
