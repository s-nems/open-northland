import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { UnitId } from '@open-northland/data/map-format';
import { type MapModel, NO_OBJECT } from '@open-northland/editor/model';
import {
  type CategoryFilter,
  type LandscapeKind,
  NO_OBJECTS,
  type ObjectCategory,
  type ObjectSet,
  shownUnits,
} from '@open-northland/editor/objects';
import type { Tile } from '../../../../../view/picking.js';
import type { ObjectsMap } from '../map.js';
import { ownedOn } from '../owned/hit.js';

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
  return {
    nodes: new Set([...a.nodes, ...b.nodes]),
    shoals: new Set([...a.shoals, ...b.shoals]),
    units: new Set([...a.units, ...b.units]),
  };
}

/**
 * The thing a press on node `at` takes: the unit drawn front-most under the pointer, else the landscape
 * object drawn there, else what stands on the node: a building, person, vehicle or signpost (`ownedOn`),
 * an animal, the shoals, the landscape object. Null for nothing. A closed seat's units, which the view
 * does not hold, are never taken. It costs a pass over the units and the shoals.
 */
export function thingAt(
  model: MapModel,
  map: Pick<ObjectsMap, 'unitAt' | 'objectAt' | 'buildingOn'>,
  at: Tile,
  press: { readonly clientX: number; readonly clientY: number },
): Thing | null {
  const { terrain, script } = model.main;
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const drawn = map.unitAt(press.clientX, press.clientY);
  if (drawn !== null) return { kind: 'unit', id: drawn };
  const object = map.objectAt(press.clientX, press.clientY);
  if (object !== null) return { kind: 'landscape', node: object.row * nodeWidth + object.col };
  const owned = ownedOn(model.main, map, at.col, at.row);
  if (owned !== null) return { kind: 'unit', id: owned.id };
  const shown = shownUnits(script);
  const animal = script.units.find(
    (unit) => unit.kind === 'animal' && unit.hx === at.col && unit.hy === at.row && shown(unit),
  );
  if (animal !== undefined) return { kind: 'unit', id: animal.id };
  const node = at.row * nodeWidth + at.col;
  if (terrain.fish.some(({ hx, hy }) => hx === at.col && hy === at.row)) return { kind: 'shoal', node };
  return (terrain.lanes.objectType[node] ?? NO_OBJECT) === NO_OBJECT ? null : { kind: 'landscape', node };
}

/**
 * The things of `filter` whose node lies in the box of nodes between `from` and `to`, as a rectangle of
 * „Zaznacz” takes them: landscape objects by the category their kind has in `kinds` (one the content
 * lacks under „Inne”), the shoals, animals and the buildings, people, vehicles and signposts the view
 * holds. Its cost is the nodes of the box, the shoals and a pass over the units.
 */
export function thingsIn(
  model: MapModel,
  kinds: ReadonlyMap<string, LandscapeKind>,
  from: Tile,
  to: Tile,
  filter: CategoryFilter,
): ObjectSet {
  const { terrain, script } = model.main;
  const takes = (category: ObjectCategory): boolean => filter === 'all' || filter === category;
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const [x0, x1] = [Math.min(from.col, to.col), Math.max(from.col, to.col)];
  const [y0, y1] = [Math.min(from.row, to.row), Math.max(from.row, to.row)];
  const inside = (hx: number, hy: number): boolean => hx >= x0 && hx <= x1 && hy >= y0 && hy <= y1;
  const { objectType } = terrain.lanes;
  const categories = terrain.names.objects.map((name) => kinds.get(name)?.category ?? 'other');
  const nodes = new Set<number>();
  for (let hy = y0; hy <= y1; hy++) {
    for (let hx = x0; hx <= x1; hx++) {
      const node = hy * nodeWidth + hx;
      const type = objectType[node] ?? NO_OBJECT;
      if (type !== NO_OBJECT && takes(categories[type] ?? 'other')) nodes.add(node);
    }
  }
  const shoals = new Set(
    takes('fish') ? terrain.fish.flatMap(({ hx, hy }) => (inside(hx, hy) ? [hy * nodeWidth + hx] : [])) : [],
  );
  const shown = shownUnits(script);
  const units = new Set(
    script.units.flatMap((unit) =>
      inside(unit.hx, unit.hy) && shown(unit) && takes(unit.kind === 'animal' ? 'animals' : 'owned')
        ? [unit.id]
        : [],
    ),
  );
  return nodes.size + shoals.size + units.size === 0 ? NO_OBJECTS : { nodes, shoals, units };
}
