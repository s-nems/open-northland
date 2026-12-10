import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { type MapScopeModel, NO_OBJECT } from '@open-northland/editor/model';
import {
  filterTakes,
  type LandscapeKind,
  MOST_SELECTED,
  NO_OBJECTS,
  nodeIndex,
  type ObjectFilter,
  type ObjectSection,
  type ObjectSet,
  RESIDUAL_SECTION,
  setSize,
  shownUnits,
  unitSection,
} from '@open-northland/editor/objects';
import type { UnitId } from '@open-northland/map-format';
import { halfCellToScreenX, halfCellToScreenY } from '@open-northland/render';
import type { Tile } from '../../../../view/picking.js';
import type { WorldBox } from '../../../marks/hexagon.js';
import type { ObjectsMap } from '../map.js';
import { standingOn } from '../owned/hit.js';

/** A thing „Zaznacz” takes: a landscape object or the shoals on a node, as an index into the node lanes,
 *  or a unit by id. */
export type Thing =
  | { readonly kind: 'landscape' | 'shoal'; readonly node: number }
  | { readonly kind: 'unit'; readonly id: UnitId };

/** The set of `thing` alone. */
export function thingSet(thing: Thing): ObjectSet {
  return {
    nodes: new Set(thing.kind === 'landscape' ? [thing.node] : []),
    shoals: new Set(thing.kind === 'shoal' ? [thing.node] : []),
    units: new Set(thing.kind === 'unit' ? [thing.id] : []),
  };
}

/** The one thing of `set`; null for a set of none or of more. */
export function onlyThing(set: ObjectSet): Thing | null {
  if (set.nodes.size + set.shoals.size + set.units.size !== 1) return null;
  const [node] = set.nodes;
  if (node !== undefined) return { kind: 'landscape', node };
  const [shoal] = set.shoals;
  if (shoal !== undefined) return { kind: 'shoal', node: shoal };
  const [id] = set.units;
  return id === undefined ? null : { kind: 'unit', id };
}

/** Whether `set` holds `thing`. */
export function holdsThing(set: ObjectSet, thing: Thing): boolean {
  if (thing.kind === 'unit') return set.units.has(thing.id);
  return (thing.kind === 'landscape' ? set.nodes : set.shoals).has(thing.node);
}

/** `set` with `thing` added, or taken out where it holds it already, as Shift + click does. */
export function toggled(set: ObjectSet, thing: Thing): ObjectSet {
  const flip = <Key>(keys: ReadonlySet<Key>, key: Key): ReadonlySet<Key> => {
    const next = new Set(keys);
    if (!next.delete(key)) next.add(key);
    return next;
  };
  if (thing.kind === 'unit') return { ...set, units: flip(set.units, thing.id) };
  if (thing.kind === 'landscape') return { ...set, nodes: flip(set.nodes, thing.node) };
  return { ...set, shoals: flip(set.shoals, thing.node) };
}

/** Both sets' things together. */
export function joined(a: ObjectSet, b: ObjectSet): ObjectSet {
  const both = <Key>(first: ReadonlySet<Key>, second: ReadonlySet<Key>): ReadonlySet<Key> => {
    const keys = new Set(first);
    for (const key of second) keys.add(key);
    return keys;
  };
  return { nodes: both(a.nodes, b.nodes), shoals: both(a.shoals, b.shoals), units: both(a.units, b.units) };
}

/**
 * The thing a press on node `at` takes: the unit drawn under the pointer, ranked as the game's click
 * ranks them, else the landscape object drawn there, else what stands on the node: a building, person,
 * vehicle or signpost (`standingOn`), an animal, the shoals, the landscape object. A building's walls
 * beside its picture take nothing. Null for nothing. A closed seat's units, which the view
 * does not hold, are never taken. It costs a pass over the units and the shoals.
 */
export function thingAt(
  scope: MapScopeModel,
  map: Pick<ObjectsMap, 'unitAt' | 'objectAt'>,
  at: Tile,
  press: { readonly clientX: number; readonly clientY: number },
): Thing | null {
  const { terrain, script } = scope;
  const drawn = map.unitAt(press.clientX, press.clientY);
  if (drawn !== null) return { kind: 'unit', id: drawn };
  const object = map.objectAt(press.clientX, press.clientY);
  if (object !== null) return { kind: 'landscape', node: nodeIndex(terrain, object.col, object.row) };
  const owned = standingOn(scope, at.col, at.row);
  if (owned !== null) return { kind: 'unit', id: owned.id };
  const shown = shownUnits(script);
  const animal = script.units.find(
    (unit) => unit.kind === 'animal' && unit.hx === at.col && unit.hy === at.row && shown(unit),
  );
  if (animal !== undefined) return { kind: 'unit', id: animal.id };
  const node = nodeIndex(terrain, at.col, at.row);
  if (terrain.fish.some(({ hx, hy }) => hx === at.col && hy === at.row)) return { kind: 'shoal', node };
  return (terrain.lanes.objectType[node] ?? NO_OBJECT) === NO_OBJECT ? null : { kind: 'landscape', node };
}

/** The category of the landscape object on each node of `scope`'s terrain, by its graphic. */
const landscapeCategories = (
  scope: MapScopeModel,
  kinds: ReadonlyMap<string, LandscapeKind>,
): readonly ObjectCategory[] =>
  scope.terrain.names.objects.map((name) => kinds.get(name)?.category ?? 'other');

/** Calls `visit` with each thing of `set` and its category. It costs a pass over the units where `set`
 *  holds any. */
function eachCategory(
  scope: MapScopeModel,
  kinds: ReadonlyMap<string, LandscapeKind>,
  set: ObjectSet,
  visit: (thing: Thing, category: ObjectCategory, node: number) => void,
): void {
  const { terrain, script } = scope;
  const categories = landscapeCategories(scope, kinds);
  for (const node of set.nodes)
    visit(
      { kind: 'landscape', node },
      categories[terrain.lanes.objectType[node] ?? NO_OBJECT] ?? 'other',
      node,
    );
  for (const node of set.shoals) visit({ kind: 'shoal', node }, 'fish', node);
  if (set.units.size === 0) return;
  for (const unit of script.units)
    if (set.units.has(unit.id))
      visit({ kind: 'unit', id: unit.id }, unitCategory(unit.kind), nodeIndex(terrain, unit.hx, unit.hy));
}

/** The category of the things of `set` on each node they stand on; of several on one node, a unit's
 *  before a shoal's before a landscape object's. */
export function selectionCategories(
  scope: MapScopeModel,
  kinds: ReadonlyMap<string, LandscapeKind>,
  set: ObjectSet,
): ReadonlyMap<number, ObjectCategory> {
  const byNode = new Map<number, ObjectCategory>();
  eachCategory(scope, kinds, set, (_thing, category, node) => byNode.set(node, category));
  return byNode;
}

/** How many things of each category `set` holds. */
export function categoryCounts(
  scope: MapScopeModel,
  kinds: ReadonlyMap<string, LandscapeKind>,
  set: ObjectSet,
): ReadonlyMap<ObjectCategory, number> {
  const counts = new Map<ObjectCategory, number>();
  eachCategory(scope, kinds, set, (_thing, category) =>
    counts.set(category, (counts.get(category) ?? 0) + 1),
  );
  return counts;
}

/** The things of `set` of category `category`. */
export function ofCategory(
  scope: MapScopeModel,
  kinds: ReadonlyMap<string, LandscapeKind>,
  set: ObjectSet,
  category: ObjectCategory,
): ObjectSet {
  const nodes = new Set<number>();
  const shoals = new Set<number>();
  const units = new Set<UnitId>();
  eachCategory(scope, kinds, set, (thing, of) => {
    if (of !== category) return;
    if (thing.kind === 'unit') units.add(thing.id);
    else (thing.kind === 'landscape' ? nodes : shoals).add(thing.node);
  });
  return { nodes, shoals, units };
}

/** World px between neighbouring nodes of a row, and between node rows. */
const NODE_STEP = { x: halfCellToScreenX(1, 0), y: halfCellToScreenY(1) } as const;

/** The things of `filter` a rectangle of „Zaznacz” over world box `box` takes that `held` lacks, or
 *  past {@link MOST_SELECTED} only how many. Its cost is the box's nodes, the rows below it the highest
 *  `lift` raises into it, the shoals and a pass over the units. */
export function thingsIn(
  scope: MapScopeModel,
  kinds: ReadonlyMap<string, LandscapeKind>,
  box: WorldBox,
  lift: ObjectsMap['lift'],
  filter: ObjectFilter,
  held: ObjectSet,
): ObjectSet | { readonly count: number } {
  const { terrain, script } = scope;
  const takes = (section: ObjectSection): boolean => filterTakes(filter, section);
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const nodeHeight = terrain.height * HALF_CELLS_PER_CELL;
  // The ground lifts a node up the screen, never down, and an odd row stands half a node further right.
  const x0 = Math.max(0, Math.floor(box.minX / NODE_STEP.x) - 1);
  const x1 = Math.min(nodeWidth - 1, Math.ceil(box.maxX / NODE_STEP.x));
  const y0 = Math.max(0, Math.floor(box.minY / NODE_STEP.y));
  const y1 = Math.min(nodeHeight - 1, Math.ceil((box.maxY + lift.maxLift) / NODE_STEP.y));
  const inside = (hx: number, hy: number): boolean => {
    const x = halfCellToScreenX(hx, hy);
    const y = halfCellToScreenY(hy) - lift.liftAtNode(hx, hy);
    return x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
  };
  const { objectType } = terrain.lanes;
  const sections = terrain.names.objects.map((name) => kinds.get(name)?.section ?? RESIDUAL_SECTION);
  let count = setSize(held);
  /** Takes `key` into `keys` while the selection has room, and counts it. */
  const take = <Key>(keys: Set<Key>, key: Key): void => {
    count++;
    if (count <= MOST_SELECTED) keys.add(key);
  };
  const nodes = new Set<number>();
  for (let hy = y0; hy <= y1; hy++) {
    for (let hx = x0; hx <= x1; hx++) {
      const node = hy * nodeWidth + hx;
      const type = objectType[node] ?? NO_OBJECT;
      if (
        type !== NO_OBJECT &&
        takes(sections[type] ?? RESIDUAL_SECTION) &&
        !held.nodes.has(node) &&
        inside(hx, hy)
      )
        take(nodes, node);
    }
  }
  const shoals = new Set<number>();
  if (takes('fish'))
    for (const { hx, hy } of terrain.fish) {
      const node = hy * nodeWidth + hx;
      if (inside(hx, hy) && !held.shoals.has(node) && !shoals.has(node)) take(shoals, node);
    }
  const shown = shownUnits(script);
  const units = new Set<UnitId>();
  for (const unit of script.units)
    if (inside(unit.hx, unit.hy) && shown(unit) && takes(unitSection(unit.kind)) && !held.units.has(unit.id))
      take(units, unit.id);
  if (count > MOST_SELECTED) return { count };
  return nodes.size + shoals.size + units.size === 0 ? NO_OBJECTS : { nodes, shoals, units };
}
