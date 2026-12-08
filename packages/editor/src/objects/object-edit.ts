import type { Seat, SubMapId } from '@open-northland/data';
import { HALF_CELLS_PER_CELL, NEUTRAL_TINT } from '@open-northland/data';
import type { GroundTable, ScriptDocument } from '@open-northland/map-format';
import { type Change, commitDocumentEdit, type History } from '../history/index.js';
import {
  type CatalogueText,
  type EditStep,
  IN_SET,
  type MapModel,
  type MapScopeModel,
  NO_CHEST,
  NO_OBJECT,
  NO_OWNER,
  OUT_OF_SET,
  scopeOf,
} from '../model/index.js';
import { SHOAL_FISH } from './fish.js';
import {
  conditionLevel,
  conditionPct,
  fieldRefusal,
  groundRefusalAt,
  type LandscapeKind,
  type LandscapeRefusal,
} from './landscape.js';
import { isOwnedUnit, setOwner } from './owned.js';
import type { SharedField } from './person-fields.js';
import type { CopiedLandscape, ObjectSet } from './selection.js';

/** Puts `next`, an edit of the units of `scope`'s script, in place as one step of the Objects stage. */
export function commitUnitsEdit(
  model: MapModel,
  history: History,
  scope: Pick<MapScopeModel, 'subMap' | 'script'>,
  step: CatalogueText,
  next: ScriptDocument,
): void {
  const { subMap, script } = scope;
  commitDocumentEdit(model, history, {
    stage: 'objects',
    subMap,
    step,
    swaps: [{ document: 'script', subMap, base: script, next, parts: ['units'] }],
  });
}

/** One terrain edit of the scope `subMap` by `write`, recorded in `history` as the step `step` names. */
function editScopeTerrain(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  step: EditStep,
  write: (edit: ReturnType<MapModel['editTerrain']>) => void,
): void {
  const edit = model.editTerrain(subMap);
  let change: Change | null = null;
  try {
    write(edit);
  } finally {
    change = edit.finish(step);
  }
  if (change !== null) history.record(change);
}

/**
 * The landscape object on node `node` of the scope `subMap` made `next`, another kind of it, level or owner,
 * as one undo step named by `step`; or why not: the node's ground takes no such kind, the kind has no
 * such level or no owner, or the dictionary has no room for it (`gone` where the node holds no object).
 * A kind the content lacks keeps its ground and its fields unchecked, as the map holds it.
 */
export function editLandscapeObject(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  grounds: GroundTable,
  kinds: ReadonlyMap<string, LandscapeKind>,
  node: number,
  next: CopiedLandscape,
  step: EditStep,
): LandscapeRefusal | 'gone' | null {
  const { terrain } = scopeOf(model, subMap);
  if ((terrain.lanes.objectType[node] ?? NO_OBJECT) === NO_OBJECT) return 'gone';
  const kind = kinds.get(next.name);
  if (kind !== undefined) {
    const width = terrain.width * HALF_CELLS_PER_CELL;
    const refusal =
      groundRefusalAt(terrain, grounds, kind, node % width, Math.floor(node / width)) ??
      fieldRefusal(terrain, kind, next.level, next.owner);
    if (refusal !== null) return refusal;
  }
  editScopeTerrain(model, history, subMap, step, (edit) => {
    edit.set('objectType', node, edit.nameIndex('objects', next.name));
    edit.set('objectLevel', node, next.level);
    edit.set('objectOwner', node, next.owner ?? NO_OWNER);
    edit.set('objectChest', node, next.chest ?? NO_CHEST);
    edit.set('objectTint', node, next.tint ?? NEUTRAL_TINT);
    edit.set('objectInfinite', node, next.infinite === true ? IN_SET : OUT_OF_SET);
  });
  return null;
}

/** The kind of the object on each of `nodes` of `scope`, for the nodes whose kind `kinds` holds. */
function kindsOn(
  scope: MapScopeModel,
  kinds: ReadonlyMap<string, LandscapeKind>,
  nodes: Iterable<number>,
): [number, LandscapeKind][] {
  const { lanes, names } = scope.terrain;
  return [...nodes].flatMap((node): [number, LandscapeKind][] => {
    const kind = kinds.get(names.objects[lanes.objectType[node] ?? NO_OBJECT] ?? '');
    return kind === undefined ? [] : [[node, kind]];
  });
}

/** The condition in percent the objects on `nodes` of `scope` share, of the kinds `kinds` holds, or that
 *  they differ; null where none of them stands. */
export function sharedCondition(
  scope: MapScopeModel,
  kinds: ReadonlyMap<string, LandscapeKind>,
  nodes: Iterable<number>,
): SharedField<number> | null {
  const levels = scope.terrain.lanes.objectLevel;
  const held = new Set(
    kindsOn(scope, kinds, nodes).map(([node, kind]) => conditionPct(kind, levels[node] ?? 0)),
  );
  if (held.size > 1) return { kind: 'mixed' };
  const [value] = held;
  return value === undefined ? null : { kind: 'same', value };
}

/** The objects on `nodes` of the scope `subMap`, of the kinds `kinds` holds, given condition `pct` as
 *  each kind's nearest level, as one undo step named by `step`; nothing where every one holds it. */
export function setConditions(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  kinds: ReadonlyMap<string, LandscapeKind>,
  nodes: Iterable<number>,
  pct: number,
  step: EditStep,
): void {
  const scope = scopeOf(model, subMap);
  const levels = scope.terrain.lanes.objectLevel;
  const changed = kindsOn(scope, kinds, nodes).flatMap(([node, kind]): [number, number][] => {
    const level = conditionLevel(kind, pct);
    return levels[node] === level ? [] : [[node, level]];
  });
  if (changed.length === 0) return;
  editScopeTerrain(model, history, subMap, step, (edit) => {
    for (const [node, level] of changed) edit.set('objectLevel', node, level);
  });
}

/** Whether the deposits on `nodes` of `scope`, of the kinds `kinds` holds, share their infinite flag, or
 *  differ; null where none of them stands. */
export function sharedInfinite(
  scope: MapScopeModel,
  kinds: ReadonlyMap<string, LandscapeKind>,
  nodes: Iterable<number>,
): SharedField<boolean> | null {
  const flags = scope.terrain.lanes.objectInfinite;
  const held = new Set(kindsOn(scope, kinds, nodes).map(([node]) => flags[node] === IN_SET));
  if (held.size > 1) return { kind: 'mixed' };
  const [value] = held;
  return value === undefined ? null : { kind: 'same', value };
}

/** Mark the deposits on `nodes` of `subMap`, of the kinds `kinds` holds, as infinite or finite in one
 *  undo step; marking infinite also raises the level to full. Nothing where every one already matches. */
export function setInfinite(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  kinds: ReadonlyMap<string, LandscapeKind>,
  nodes: Iterable<number>,
  infinite: boolean,
  step: EditStep,
): void {
  const scope = scopeOf(model, subMap);
  const { objectInfinite, objectLevel } = scope.terrain.lanes;
  const flag = infinite ? IN_SET : OUT_OF_SET;
  const changed = kindsOn(scope, kinds, nodes).filter(
    ([node, kind]) => objectInfinite[node] !== flag || (infinite && objectLevel[node] !== kind.highest),
  );
  if (changed.length === 0) return;
  editScopeTerrain(model, history, subMap, step, (edit) => {
    for (const [node, kind] of changed) {
      edit.set('objectInfinite', node, flag);
      if (infinite && objectLevel[node] !== kind.highest) edit.set('objectLevel', node, kind.highest);
    }
  });
}

/** The shoals on node `(hx, hy)` of the scope `subMap` given `count` fish each, as one undo step named by
 *  `step`, their places in the list kept; or why not: no shoal stands there, or a shoal holds no such
 *  count. */
export function setShoalFish(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  hx: number,
  hy: number,
  count: number,
  step: EditStep,
): 'gone' | 'count' | null {
  const { terrain } = scopeOf(model, subMap);
  const at = terrain.fish.flatMap((shoal, index) => (shoal.hx === hx && shoal.hy === hy ? [index] : []));
  if (at.length === 0) return 'gone';
  if (!Number.isInteger(count) || count < SHOAL_FISH.least || count > SHOAL_FISH.most) return 'count';
  editScopeTerrain(model, history, subMap, step, (edit) => {
    for (const index of at) edit.replaceFish(index, { hx, hy, count });
  });
  return null;
}

/** Whether every thing of `set` on `scope` can have an owner: a building, person, vehicle or
 *  signpost, or a wall or gate of a kind `kinds` holds; false for an empty set. */
export function ownable(
  scope: MapScopeModel,
  set: ObjectSet,
  kinds: ReadonlyMap<string, LandscapeKind>,
): boolean {
  if (set.shoals.size > 0 || set.nodes.size + set.units.size === 0) return false;
  const { terrain, script } = scope;
  const nameOf = (node: number) => terrain.names.objects[terrain.lanes.objectType[node] ?? NO_OBJECT];
  if (![...set.nodes].every((node) => kinds.get(nameOf(node) ?? '')?.ownable === true)) return false;
  return script.units.every((unit) => !set.units.has(unit.id) || isOwnedUnit(unit));
}

/**
 * Every thing of `set` on the scope `subMap` given to `seat`, or to nobody with null, as one undo step named
 * by `step`: the walls and gates in one edit of the terrain, and the units with the crew ties the change
 * leaves across two owners left out (`setOwner`). A unit always has an owner, so null leaves the units as
 * they are.
 */
export function setOwners(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  set: ObjectSet,
  seat: Seat | null,
  step: EditStep,
): void {
  const { terrain, script: base } = scopeOf(model, subMap);
  const script = seat === null ? base : setOwner(base, set.units, seat);
  const owner = seat ?? NO_OWNER;
  const walls = [...set.nodes].filter(
    (node) =>
      (terrain.lanes.objectType[node] ?? NO_OBJECT) !== NO_OBJECT &&
      terrain.lanes.objectOwner[node] !== owner,
  );
  if (walls.length === 0 && script === base) return;
  history.begin(step.name);
  try {
    if (walls.length > 0)
      editScopeTerrain(model, history, subMap, step, (edit) => {
        for (const node of walls) edit.set('objectOwner', node, owner);
      });
    commitDocumentEdit(model, history, {
      stage: step.stage,
      subMap,
      step: step.name,
      swaps: [{ document: 'script', subMap, base, next: script, parts: ['units'] }],
    });
  } finally {
    history.end();
  }
}
