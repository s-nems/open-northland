import type { SubMapId } from '@open-northland/data';
import type { GroupId, UnitId } from '@open-northland/map-format';
import { commitDocumentEdit, type History } from '../history/index.js';
import { type EditStep, type MapModel, type MapScopeModel, NO_OBJECT, scopeOf } from '../model/index.js';
import { groupOf, withoutUnitsAndTrades } from '../players/unit-removal.js';
import { shownUnits } from './census.js';
import type { LandscapeKind } from './landscape.js';
import { nodeIndex, onLattice } from './nodes.js';
import { filterTakes, type ObjectFilter, type ObjectSection, unitSection } from './tree.js';

/** What a stroke of the eraser takes off: the nodes of landscape objects, the shoals by their place in
 *  the terrain's list, and units by id. */
export interface ErasedObjects {
  readonly nodes: ReadonlySet<number>;
  readonly shoals: ReadonlySet<number>;
  readonly units: ReadonlySet<UnitId>;
}

/** The building whose walls stand on a node, by an index into the node lanes, in the world the view
 *  shows; null for none. */
export type BuildingOn = (node: number) => UnitId | null;

/** The objects one stroke of the eraser has marked so far. */
export interface EraserMarks {
  /** Mark what stands on `nodes` and the filter takes. */
  mark(nodes: Iterable<number>): void;
  readonly marked: ErasedObjects;
  /** The nodes every marked object stands on, as indexes into the node lanes. */
  readonly where: ReadonlySet<number>;
  /** How many objects are marked: the landscape objects, the shoals and the units, each one. */
  readonly count: number;
}

/**
 * The marks of one stroke of the eraser on `scope` with `filter`: the landscape objects of the kinds
 * `kinds` puts in a section the filter takes, and the shoals, the animals and the buildings, people, vehicles
 * and signposts where the filter takes them, a unit on its node and a building also on its walls
 * (`buildingOn`). A closed seat's units, which the view does not hold, stay. It reads the units and
 * shoals once as it begins; then a mark costs the nodes it covers.
 */
export function eraserMarks(
  scope: MapScopeModel,
  kinds: ReadonlyMap<string, LandscapeKind>,
  filter: ObjectFilter,
  buildingOn: BuildingOn,
): EraserMarks {
  const { terrain } = scope;
  const takes = (section: ObjectSection): boolean => filterTakes(filter, section);
  const byNode = <Value>(entries: Iterable<readonly [number, Value]>): Map<number, Value[]> => {
    const index = new Map<number, Value[]>();
    for (const [node, value] of entries) {
      const held = index.get(node);
      if (held === undefined) index.set(node, [value]);
      else held.push(value);
    }
    return index;
  };
  const shown = shownUnits(scope.script);
  const unitsAt = byNode(
    scope.script.units.flatMap((unit) =>
      shown(unit) && takes(unitSection(unit.kind)) && onLattice(terrain, unit.hx, unit.hy)
        ? [[nodeIndex(terrain, unit.hx, unit.hy), unit.id] as const]
        : [],
    ),
  );
  const walls = takes('buildings');
  const shoalsAt = byNode(
    takes('fish')
      ? terrain.fish.flatMap((shoal, at) =>
          onLattice(terrain, shoal.hx, shoal.hy)
            ? [[nodeIndex(terrain, shoal.hx, shoal.hy), at] as const]
            : [],
        )
      : [],
  );
  const nodes = new Set<number>();
  const shoals = new Set<number>();
  const units = new Set<UnitId>();
  const where = new Set<number>();
  return {
    mark(covered) {
      const { lanes, names } = terrain;
      for (const node of covered) {
        const type = lanes.objectType[node] ?? NO_OBJECT;
        const kind = type === NO_OBJECT ? undefined : kinds.get(names.objects[type] ?? '');
        // A kind the content lacks has no section but „Wszystko”'s.
        if (type !== NO_OBJECT && (filter === 'all' || (kind !== undefined && takes(kind.section))))
          nodes.add(node);
        for (const at of shoalsAt.get(node) ?? []) shoals.add(at);
        for (const id of unitsAt.get(node) ?? []) units.add(id);
        const building = walls ? buildingOn(node) : null;
        if (building !== null) units.add(building);
        if (nodes.has(node) || shoalsAt.has(node) || unitsAt.has(node) || building !== null) where.add(node);
      }
    },
    marked: { nodes, shoals, units },
    where,
    get count() {
      return nodes.size + shoals.size + units.size;
    },
  };
}

/** The groups the units of `erased` belong to, each with how many of them it holds. */
export function erasedGroups(
  scope: MapScopeModel,
  erased: { readonly units: ReadonlySet<UnitId> },
): ReadonlyMap<GroupId, number> {
  const groups = new Map<GroupId, number>();
  for (const unit of scope.script.units) {
    const group = groupOf(unit);
    if (group === undefined || !erased.units.has(unit.id)) continue;
    groups.set(group, (groups.get(group) ?? 0) + 1);
  }
  return groups;
}

/**
 * Take `erased` off the main map or sub-map `subMap` as one undo step named by `step`: its landscape
 * objects and shoals in one edit of the terrain, its units in one edit of the script with every link
 * another unit holds to them and the offers of a group of buildings left without a building
 * (`withoutUnitsAndTrades`). Ground stays as it is. A unit a rule's group holds leaves the group. Leaves
 * no step when it takes nothing off.
 */
export function eraseObjects(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  erased: ErasedObjects,
  step: EditStep,
): void {
  history.begin(step.name);
  try {
    takeOff(model, history, subMap, erased, step);
  } finally {
    history.end();
  }
}

/**
 * Run `place` and take `erased` off as one undo step named by `step`: what a placement with „Zastępuj”
 * stands in place of goes as the eraser takes it off ({@link eraseObjects}). `place` reads the map as it
 * stands, before anything is taken off. Whether `place` placed; where it placed nothing, nothing goes.
 */
export function replaceObjects(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  erased: ErasedObjects,
  step: EditStep,
  place: () => boolean,
): boolean {
  history.begin(step.name);
  try {
    return placeOver(model, history, subMap, erased, step, place);
  } finally {
    history.end();
  }
}

/** {@link replaceObjects} recorded in the step `history` holds open, as a held press of „Postaw” places
 *  copy after copy in one step. */
export function placeOver(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  erased: ErasedObjects,
  step: EditStep,
  place: () => boolean,
): boolean {
  if (!place()) return false;
  takeOff(model, history, subMap, erased, step);
  return true;
}

/** Record taking `erased` off in the step `history` holds open. */
function takeOff(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  erased: ErasedObjects,
  step: EditStep,
): void {
  const { terrain, script } = scopeOf(model, subMap);
  const next = withoutUnitsAndTrades(script, erased.units);
  if (erased.nodes.size > 0 || erased.shoals.size > 0) {
    const edit = model.editTerrain(subMap);
    try {
      for (const node of erased.nodes) {
        if (terrain.lanes.objectType[node] !== NO_OBJECT) edit.set('objectType', node, NO_OBJECT);
      }
      // From the last, so the places of the ones before stay.
      for (const at of [...erased.shoals].sort((a, b) => b - a)) edit.removeFish(at);
    } finally {
      const change = edit.finish(step);
      if (change !== null) history.record(change);
    }
  }
  if (next !== script) {
    commitDocumentEdit(model, history, {
      stage: step.stage,
      subMap,
      step: step.name,
      swaps: [{ document: 'script', subMap, base: script, next, parts: ['units'] }],
    });
  }
}
