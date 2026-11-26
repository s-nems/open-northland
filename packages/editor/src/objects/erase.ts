import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { GroupId, SubMapId, UnitId } from '@open-northland/data/map-format';
import { commitDocumentEdit, type History } from '../history/index.js';
import {
  type EditorTerrain,
  type EditStep,
  type MapModel,
  type MapScopeModel,
  NO_OBJECT,
  scopeOf,
} from '../model/index.js';
import type { LandscapeKind, ObjectCategory } from './landscape.js';
import { type LatticeNode, nodeIndex, onLattice } from './nodes.js';

/** What „Gumka” takes off (UI.md "Eraser"): everything, or the objects of one category. */
export type EraserFilter = 'all' | ObjectCategory;

/** Node rows to a cell row. */
const ROW_NODES = HALF_CELLS_PER_CELL;
/** On ground whose vertices are equally far apart a cell row lies the square root of three halves of a
 *  cell's width down, so a step down counts three times its square. */
const ROW_WEIGHT = 3;

/**
 * The nodes of `terrain` inside the outline of a brush `size` cells wide centred on node `centre`, as
 * indexes into the node lanes: nearer than half a cell past the vertices a stamp of „Koło” covers
 * (`brush.ts`), so the outline's radius is `size` half cells and a brush one cell wide takes its node
 * alone. Its cost is the nodes in the outline's box.
 */
export function eraserNodes(terrain: EditorTerrain, centre: LatticeNode, size: number): number[] {
  // Across in quarter cells, so an odd node row's quarter cell shift is whole, and down in node rows:
  // both twice the half cells and the cell rows the radius is measured in.
  const across = (hx: number, hy: number): number => 2 * hx + (hy & 1);
  const centreAcross = across(centre.hx, centre.hy);
  const radius = 2 * size;
  const rows = Math.ceil(size / Math.sqrt(ROW_WEIGHT)) * ROW_NODES;
  const nodes: number[] = [];
  for (let hy = centre.hy - rows; hy <= centre.hy + rows; hy++) {
    for (let hx = centre.hx - size; hx <= centre.hx + size; hx++) {
      if (!onLattice(terrain, hx, hy)) continue;
      const dx = across(hx, hy) - centreAcross;
      const dy = hy - centre.hy;
      if (dx * dx + ROW_WEIGHT * dy * dy < radius * radius) nodes.push(nodeIndex(terrain, hx, hy));
    }
  }
  return nodes;
}

/** What a stroke of the eraser takes off: the nodes of landscape objects, the shoals by their place in
 *  the terrain's list, and animal units by id. */
export interface ErasedObjects {
  readonly nodes: ReadonlySet<number>;
  readonly shoals: ReadonlySet<number>;
  readonly animals: ReadonlySet<UnitId>;
}

/** The objects one stroke of the eraser has marked so far. */
export interface EraserMarks {
  /** Mark what stands on `nodes` and the filter takes. */
  mark(nodes: Iterable<number>): void;
  readonly marked: ErasedObjects;
  /** The nodes every marked object stands on, as indexes into the node lanes. */
  readonly where: ReadonlySet<number>;
  /** How many objects are marked: the landscape objects, the shoals and the animals, each one. */
  readonly count: number;
}

/**
 * The marks of one stroke of the eraser on `scope` with `filter`: the landscape objects of the kinds
 * `kinds` puts in the filter's category, and the shoals and animals where the filter takes them. A
 * building, a person, a vehicle or a signpost stays. It reads the units and shoals once as it begins;
 * then a mark costs the nodes it covers.
 */
export function eraserMarks(
  scope: MapScopeModel,
  kinds: ReadonlyMap<string, LandscapeKind>,
  filter: EraserFilter,
): EraserMarks {
  const { terrain } = scope;
  const takes = (category: ObjectCategory): boolean => filter === 'all' || filter === category;
  const byNode = <Value>(entries: Iterable<readonly [number, Value]>): Map<number, Value[]> => {
    const index = new Map<number, Value[]>();
    for (const [node, value] of entries) {
      const held = index.get(node);
      if (held === undefined) index.set(node, [value]);
      else held.push(value);
    }
    return index;
  };
  const animalsAt = byNode(
    takes('animals')
      ? scope.script.units.flatMap((unit) =>
          unit.kind === 'animal' && onLattice(terrain, unit.hx, unit.hy)
            ? [[nodeIndex(terrain, unit.hx, unit.hy), unit.id] as const]
            : [],
        )
      : [],
  );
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
  const animals = new Set<UnitId>();
  const where = new Set<number>();
  return {
    mark(covered) {
      const { lanes, names } = terrain;
      for (const node of covered) {
        const type = lanes.objectType[node] ?? NO_OBJECT;
        const kind = type === NO_OBJECT ? undefined : kinds.get(names.objects[type] ?? '');
        // A kind the content lacks has no category but „Wszystko”'s.
        if (type !== NO_OBJECT && (filter === 'all' || (kind !== undefined && takes(kind.category))))
          nodes.add(node);
        for (const at of shoalsAt.get(node) ?? []) shoals.add(at);
        for (const id of animalsAt.get(node) ?? []) animals.add(id);
        if (nodes.has(node) || shoalsAt.has(node) || animalsAt.has(node)) where.add(node);
      }
    },
    marked: { nodes, shoals, animals },
    where,
    get count() {
      return nodes.size + shoals.size + animals.size;
    },
  };
}

/** The groups the animals of `erased` belong to, each with how many of them it holds. */
export function erasedGroups(scope: MapScopeModel, erased: ErasedObjects): ReadonlyMap<GroupId, number> {
  const groups = new Map<GroupId, number>();
  for (const unit of scope.script.units) {
    if (unit.kind !== 'animal' || unit.group === undefined || !erased.animals.has(unit.id)) continue;
    groups.set(unit.group, (groups.get(unit.group) ?? 0) + 1);
  }
  return groups;
}

/**
 * Take `erased` off the main map or sub-map `subMap` as one undo step named by `step`: its landscape
 * objects and shoals in one edit of the terrain, its animals in one edit of the script. Ground stays as
 * it is. Nothing names an animal unit, so no other unit or family loses a reference; an animal a rule's
 * group holds leaves the group. Leaves no step when it takes nothing off.
 */
export function eraseObjects(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  erased: ErasedObjects,
  step: EditStep,
): void {
  const { terrain, script } = scopeOf(model, subMap);
  const units = script.units.filter((unit) => !(unit.kind === 'animal' && erased.animals.has(unit.id)));
  const onTerrain = erased.nodes.size > 0 || erased.shoals.size > 0;
  if (!onTerrain && units.length === script.units.length) return;
  history.begin(step.name);
  try {
    if (onTerrain) {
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
    if (units.length !== script.units.length) {
      commitDocumentEdit(model, history, {
        stage: step.stage,
        subMap,
        step: step.name,
        swaps: [{ document: 'script', subMap, base: script, next: { ...script, units }, parts: ['units'] }],
      });
    }
  } finally {
    history.end();
  }
}
